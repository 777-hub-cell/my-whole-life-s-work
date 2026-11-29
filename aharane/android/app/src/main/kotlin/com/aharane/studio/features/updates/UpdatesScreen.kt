package com.aharane.studio.features.updates

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.aharane.studio.core.network.AharaneRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

@Composable
fun UpdatesScreen(repository: UpdatesDataSource, connected: Boolean, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val store = remember(repository.serverCacheKey) { NativeUpdateStore(context, repository.serverCacheKey) }
    val installer = remember { ApkUpdateInstaller(context.applicationContext) }
    var state by remember(repository.serverCacheKey) { mutableStateOf(JSONObject()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var catalogueVersion by remember { mutableStateOf("") }
    var confirmRuntime by remember { mutableStateOf(false) }
    val installed = remember {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(context.packageName, 0)
    }
    val installedCode = if (Build.VERSION.SDK_INT >= 28) installed.longVersionCode else {
        @Suppress("DEPRECATION")
        installed.versionCode.toLong()
    }
    suspend fun save(next: JSONObject) {
        store.write(next)
        withContext(Dispatchers.Main) { state = JSONObject(next.toString()) }
    }
    suspend fun refresh(check: Boolean) {
        val next = if (check) repository.checkForUpdates() else repository.updateCentreStatus()
        require(next.optBoolean("ok") && next.optInt("schemaVersion") == 1) { "Unsupported update status response." }
        save(next)
    }
    LaunchedEffect(repository.serverCacheKey, connected) {
        state = store.read()
        catalogueVersion = repository.cachedLibrary("private")?.version.orEmpty()
        if (connected) {
            try { refresh(false) }
            catch (failure: Exception) { error = failure.message ?: "Could not retrieve update status." }
        }
    }
    val operation = state.optJSONObject("operation")
    val operationStatus = operation?.optString("status").orEmpty()
    LaunchedEffect(operation?.optString("id"), operationStatus, connected) {
        if (connected && operationStatus in setOf("validating", "preflight", "staging", "applying", "checking-health", "rolling-back", "restarting", "queued")) {
            delay(2_000)
            try { refresh(false) } catch (failure: Exception) { error = "Reconnecting: " + failure.message.orEmpty() }
        }
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        TextButton(onClick = onBack) { Text("Back") }
        Text("Updates", style = MaterialTheme.typography.headlineSmall)
        Text("Installed Android app: " + installed.versionName + " (" + installedCode + ")")
        Text("Last successful check: " + state.optString("checkedAt", "").takeUnless { it == "null" }.orEmpty().ifBlank { "Not checked" })
        Button(
            modifier = Modifier.fillMaxWidth().testTag("check-for-updates"),
            enabled = connected && !busy,
            onClick = {
                scope.launch {
                    busy = true; error = ""
                    try {
                        refresh(true)
                        val catalogue = repository.syncLibrary("private")
                        catalogueVersion = catalogue?.version.orEmpty()
                        repository.syncLibrary("public")
                    } catch (failure: Exception) { error = failure.message ?: "Update check failed. Saved definitions remain available." }
                    finally { busy = false }
                }
            }
        ) { Text(if (busy) "Working…" else "Check for updates") }
        if (!connected) Text("Offline · saved update results and Library remain available.")
        if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("update-error"))
        UpdateCard("Library definitions") {
            val library = state.optJSONObject("library") ?: JSONObject()
            Text("Saved catalogue: " + catalogueVersion.take(12).ifBlank { "Not downloaded" })
            Text("Server catalogue: " + library.optString("currentVersion").take(12).ifBlank { "Unknown" })
            Text("Compatible Engine and Node definitions sync without restarting your server.")
        }
        UpdateCard("Aharane server runtime") {
            val runtime = state.optJSONObject("runtime") ?: JSONObject()
            Text("Running: " + runtime.optString("currentVersion").ifBlank { "Unknown" })
            Text("Approved: " + runtime.optString("latestVersion").takeUnless { it == "null" }.orEmpty().ifBlank { "Unavailable" })
            Text(runtime.optString("reason").ifBlank { runtime.optString("status", "Not checked") })
            if (runtime.optString("releaseNotes").isNotBlank()) Text(runtime.optString("releaseNotes"))
            if (operation != null) Text("Operation " + operation.optString("id") + ": " + operationStatus + operation.optString("error").takeUnless { it == "null" }.orEmpty().let { if (it.isBlank()) "" else "\n" + it })
            if (runtime.optBoolean("available") && runtime.optBoolean("canApply")) {
                OutlinedButton(enabled = connected && !busy, onClick = { confirmRuntime = true }) { Text("Update server to " + runtime.optString("latestVersion")) }
            }
        }
        UpdateCard("Android app") {
            val apk = state.optJSONObject("android") ?: JSONObject()
            val available = apk.optBoolean("available") && apk.optString("status") == "approved" && apk.optLong("versionCode") > installedCode
            Text("Approved version: " + apk.optString("latestVersion").takeUnless { it == "null" }.orEmpty().ifBlank { "Unavailable" })
            Text(apk.optString("releaseNotes").ifBlank { if (available) "Android will ask you to approve installation." else "No newer approved APK is available for this installation." })
            val localStage = state.optString("localApkStage")
            if (localStage.isNotBlank()) Text("Last APK action: " + localStage)
            if (available) {
                Button(
                    enabled = connected && !busy,
                    onClick = {
                        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
                            context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName)))
                        } else scope.launch {
                            busy = true; error = ""
                            try {
                                val file = installer.downloadAndValidate(JSONObject(apk.toString())) { stage ->
                                    save(JSONObject(state.toString()).put("localApkStage", stage))
                                }
                                save(JSONObject(state.toString()).put("localApkStage", "awaiting-user-confirmation"))
                                context.startActivity(installer.installationIntent(file))
                            } catch (failure: Exception) {
                                error = failure.message ?: "APK update failed."
                                save(JSONObject(state.toString()).put("localApkStage", "failed").put("localApkError", error))
                            } finally { busy = false }
                        }
                    }
                ) { Text("Update Android app") }
            }
        }
        Spacer(Modifier.height(20.dp))
    }
    if (confirmRuntime) AlertDialog(
        onDismissRequest = { confirmRuntime = false },
        title = { Text("Apply approved server update?") },
        text = { Text("The Aharane server may restart and WhatsApp connections may briefly reconnect. Cached chats remain readable.") },
        confirmButton = {
            TextButton(onClick = {
                confirmRuntime = false
                val runtime = state.optJSONObject("runtime") ?: return@TextButton
                scope.launch {
                    busy = true; error = ""
                    try {
                        val requestId = UUID.randomUUID().toString()
                        save(JSONObject(state.toString()).put("runtimeRequestId", requestId))
                        val response = repository.applyRuntimeUpdate(runtime.getString("releaseId"), requestId)
                        save(JSONObject(state.toString()).put("operation", response.getJSONObject("operation")))
                        refresh(false)
                    } catch (failure: Exception) { error = failure.message ?: "Server update failed. Refresh status before retrying." }
                    finally { busy = false }
                }
            }) { Text("Update server") }
        },
        dismissButton = { TextButton(onClick = { confirmRuntime = false }) { Text("Cancel") } }
    )
}

@Composable
private fun UpdateCard(title: String, content: @Composable ColumnScope.() -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            content()
        }
    }
}
