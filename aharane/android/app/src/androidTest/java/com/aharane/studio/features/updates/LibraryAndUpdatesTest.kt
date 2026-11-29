package com.aharane.studio.features.updates

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.platform.app.InstrumentationRegistry
import com.aharane.studio.core.design.AharaneTheme
import com.aharane.studio.core.library.LibraryCatalogue
import com.aharane.studio.core.library.LibraryCatalogueRepository
import com.aharane.studio.core.library.LibraryCatalogueValidator
import com.aharane.studio.core.network.VisualCommandDataSource
import com.aharane.studio.features.commands.VisualCommandBuilderScreen
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.util.UUID

private fun fixture(): JSONObject {
    val payload = JSONObject().put("schemaVersion", 1).put("minimumAppVersion", "0.1.0").put("assets", JSONArray())
    fun base(id: String, kind: String, name: String) = JSONObject().put("id", id).put("kind", kind)
        .put("name", name).put("description", "Saved typed conversion").put("category", "Conversions")
        .put("version", "1.0.0").put("schemaVersion", 1).put("minimumAppVersion", "0.1.0")
        .put("accountScopes", JSONArray(listOf("private", "public"))).put("capabilities", JSONArray()).put("deprecated", false)
    fun ports() = JSONArray().put(JSONObject().put("id", "value").put("label", "Value").put("type", "string").put("required", true))
    val engine = base("aharane.conversion", "engine", "Conversions").put("operations", JSONArray().put(
        JSONObject().put("id", "value.toNumber").put("handlerId", "value.toNumber").put("inputs", ports()).put("outputs", ports())
    ))
    val node = base("node:value.toNumber", "node", "Cached conversion").put("nodeType", "value.toNumber")
        .put("engineId", "aharane.conversion").put("operationId", "value.toNumber")
        .put("ports", JSONObject().put("inputs", ports()).put("outputs", ports())).put("configurationFields", JSONArray())
    payload.getJSONArray("assets").put(engine).put(node)
    val text = payload.toString()
    val checksum = LibraryCatalogueValidator.sha256(text.toByteArray(Charsets.UTF_8))
    return JSONObject().put("catalogue", JSONObject().put("schemaVersion", 1).put("catalogueVersion", checksum).put("sha256", checksum).put("payload", text))
}

class LibraryAndUpdatesTest {
    @get:Rule val compose = createComposeRule()

    @Test fun cacheSurvivesRepositoryRecreationAndRejectsTamperedRefreshWithoutErasingIt() = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val server = "https://cache-test-" + UUID.randomUUID() + ".example/studio"
        val repository = LibraryCatalogueRepository(context)
        val saved = repository.save(server, "private", fixture())
        val tampered = fixture().also { it.getJSONObject("catalogue").put("payload", "{}") }
        try { repository.save(server, "private", tampered); fail("Tampered manifest accepted") }
        catch (_: IllegalArgumentException) {}
        val reopened = LibraryCatalogueRepository(context)
        assertEquals(saved.version, reopened.cached(server, "private")?.version)
        assertNull(reopened.cached(server, "public"))
        assertNull(reopened.cached(server + "/other", "private"))
        assertEquals(1, reopened.cached(server, "private")?.nodes?.size)
    }

    @Test fun updateResultAndOperationPersistAcrossStoreRecreation() = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val key = "test-" + UUID.randomUUID()
        NativeUpdateStore(context, key).write(JSONObject().put("checkedAt", "2026-11-29T12:00:00Z")
            .put("operation", JSONObject().put("id", "op-1").put("status", "rolled-back")))
        val restored = NativeUpdateStore(context, key).read()
        assertEquals("op-1", restored.getJSONObject("operation").getString("id"))
        assertEquals("rolled-back", restored.getJSONObject("operation").getString("status"))
    }

    @Test fun builderDisplaysSavedDefinitionsBeforePendingServerRefresh() {
        val catalogue = LibraryCatalogueValidator.validate(fixture())
        val pending = CompletableDeferred<LibraryCatalogue?>()
        val source = object : VisualCommandDataSource {
            override suspend fun cachedLibrary(account: String) = catalogue
            override suspend fun syncLibrary(account: String): LibraryCatalogue? = pending.await()
            override suspend fun visualCommands(account: String): JSONObject = error("Must not wait for this response to render cache")
            override suspend fun createVisualCommand(workflow: JSONObject): JSONObject = error("unused")
            override suspend fun updateVisualCommand(id: String, workflow: JSONObject): JSONObject = error("unused")
            override suspend fun deleteVisualCommand(id: String): JSONObject = error("unused")
            override suspend fun testVisualCommand(id: String, messageText: String): JSONObject = error("unused")
        }
        compose.setContent { AharaneTheme(themeMode = "light") { VisualCommandBuilderScreen(source, true, onBack = {}) } }
        compose.onNodeWithText("Cached conversion").performScrollTo().assertIsDisplayed()
        assertFalse(pending.isCompleted)
    }

    @Test fun updatesButtonCallsCheckAndShowsAuthenticatedResult() {
        var checks = 0
        val catalogue = LibraryCatalogueValidator.validate(fixture())
        fun status(checked: Boolean) = JSONObject().put("ok", true).put("schemaVersion", 1)
            .put("checkedAt", if (checked) "2026-11-29T12:00:00Z" else JSONObject.NULL)
            .put("runtime", JSONObject().put("currentVersion", "0.1.0").put("latestVersion", JSONObject.NULL).put("status", "unavailable"))
            .put("android", JSONObject().put("available", false).put("status", "unavailable"))
        val source = object : UpdatesDataSource {
            override val serverCacheKey = "test-ui-" + UUID.randomUUID()
            override suspend fun cachedLibrary(account: String) = catalogue
            override suspend fun syncLibrary(account: String) = catalogue
            override suspend fun updateStatus() = status(false)
            override suspend fun checkForUpdates(): JSONObject { checks++; return status(true) }
            override suspend fun applyRuntimeUpdate(releaseId: String, requestId: String): JSONObject = error("No approved runtime")
        }
        compose.setContent { AharaneTheme(themeMode = "light") { UpdatesScreen(source, true, onBack = {}) } }
        compose.waitForIdle()
        compose.onNodeWithTag("check-for-updates").assertIsDisplayed().performClick()
        compose.waitUntil(5_000) { checks == 1 && compose.onAllNodesWithText("Last successful check: 2026-11-29T12:00:00Z").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Last successful check: 2026-11-29T12:00:00Z").assertIsDisplayed()
        compose.onNodeWithText("Saved catalogue: " + catalogue.version.take(12)).assertIsDisplayed()
    }
}
