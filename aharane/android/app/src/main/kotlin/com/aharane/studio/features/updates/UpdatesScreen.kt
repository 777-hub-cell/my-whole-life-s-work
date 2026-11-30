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
        require(next.optBoolean("ok") && next.optInt("schemaVersion") == 1) {
            "The update service returned an unsupported response."
        }
        save(next)
    }

    LaunchedEffect(repository.serverCacheKey, connected) {
        state = store.read()
        catalogueVersion = repository.cachedLibrary("private")?.version.orEmpty()
        if (connected) {
            try {
                refresh(false)
                error = ""
            } catch (failure: Exception) {
                error = failure.message ?: "Could not retrieve update status."
            }
        }
    }

    val operation = state.optJSONObject("operation")
    val operationStatus = operation?.optString("status").orEmpty()
    LaunchedEffect(operation?.optString("id"), operationStatus, connected) {
        if (connected && operationStatus in setOf(
                "validating", "preflight", "staging", "applying",
                "checking-health", "rolling-back", "restarting", "queued"
            )
        ) {
            delay(2_000)
            try {
                refresh(false)
            } catch (failure: Exception) {
                error = "Reconnecting to the update service: " + failure.message.orEmpty()
            }
        }
    }

    val checkedAt = state.optString("checkedAt").takeIf { it.isNotBlank() && it != "null" }
    val library = state.optJSONObject("library") ?: JSONObject()
    val runtime = state.optJSONObject("runtime") ?: JSONObject()
    val apk = state.optJSONObject("android") ?: JSONObject()
    val runtimeAvailable = runtime.optBoolean("available") && runtime.optBoolean("canApply")
    val approvedApkAvailable = apk.optBoolean("available") &&
        apk.optString("status") == "approved" &&
        apk.optLong("versionCode") > installedCode
    val serverVersion = runtime.optString("currentVersion").takeIf { it.isNotBlank() && it != "null" }
    val approvedServerVersion = runtime.optString("latestVersion").takeIf { it.isNotBlank() && it != "null" }
    val approvedApkVersion = apk.optString("latestVersion").takeIf { it.isNotBlank() && it != "null" }
    val savedCatalogue = catalogueVersion.takeIf { it.isNotBlank() }
    val serverCatalogue = library.optString("currentVersion").takeIf { it.isNotBlank() && it != "null" }

    val runtimeMessage = when {
        !connected -> "Connect to your Aharane server to check for an approved runtime release."
        runtimeAvailable -> "An approved server update is ready to review."
        runtime.optString("status") in setOf("current", "up-to-date") -> "Your server is already up to date."
        runtime.optString("status") == "unavailable" -> "No approved server release is currently published."
        runtime.optString("reason").isNotBlank() -> runtime.optString("reason")
        else -> "Server update status has not been confirmed yet."
    }

    val apkMessage = when {
        !connected -> "Connect to check whether a newer Android app has been approved."
        approvedApkAvailable -> "A newer approved Android version is ready."
        apk.optString("status") == "unavailable" -> "No approved Android release is currently published."
        apk.optString("status") in setOf("current", "up-to-date") -> "This installation is up to date."
        else -> "No newer approved Android release is available for this installation."
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        TextButton(onClick = onBack, contentPadding = PaddingValues(horizontal = 2.dp, vertical = 6.dp)) {
            Text("Back")
        }

        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Updates", style = MaterialTheme.typography.headlineMedium)
            Text(
                "Keep your Aharane app, server and Library definitions current.",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyMedium
            )
        }

        Card(
            Modifier.fillMaxWidth().testTag("updates-overview"),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
        ) {
            Column(
                Modifier.fillMaxWidth().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(
                            if (connected) "Update service connected" else "Connect to check for updates",
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text(
                            if (connected) "Check for approved releases and sync compatible Library definitions."
                            else "Your installed app and saved Library stay available while offline.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Surface(
                        color = if (connected) MaterialTheme.colorScheme.primaryContainer
                        else MaterialTheme.colorScheme.secondaryContainer,
                        shape = MaterialTheme.shapes.large
                    ) {
                        Text(
                            if (connected) "ONLINE" else "OFFLINE",
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            color = if (connected) MaterialTheme.colorScheme.onPrimaryContainer
                            else MaterialTheme.colorScheme.onSecondaryContainer,
                            style = MaterialTheme.typography.labelSmall
                        )
                    }
                }
                Button(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("check-for-updates"),
                    enabled = connected && !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            error = ""
                            try {
                                refresh(true)
                                val privateCatalogue = repository.syncLibrary("private")
                                catalogueVersion = privateCatalogue?.version.orEmpty()
                                repository.syncLibrary("public")
                            } catch (failure: Exception) {
                                error = failure.message ?: "Update check failed. Your saved definitions were kept."
                            } finally {
                                busy = false
                            }
                        }
                    }
                ) {
                    if (busy) {
                        CircularProgressIndicator(
                            Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(Modifier.width(9.dp))
                    }
                    Text(if (busy) "Checking…" else "Check for updates")
                }
                Text(
                    checkedAt?.let { "Last successful check · $it" } ?: "No successful update check yet",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.labelSmall
                )
            }
        }

        if (error.isNotBlank()) {
            Card(
                Modifier.fillMaxWidth().testTag("update-error"),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
            ) {
                Text(
                    error,
                    Modifier.padding(14.dp),
                    color = MaterialTheme.colorScheme.onErrorContainer,
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }

        UpdateSection(
            title = "Android app",
            subtitle = "This device",
            status = when {
                approvedApkAvailable -> "UPDATE READY"
                connected -> "CHECKED"
                else -> "NOT CHECKED"
            }
        ) {
            Text(
                "Installed version",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelMedium
            )
            Text(
                "${installed.versionName ?: "Unknown version"}  ·  build $installedCode",
                style = MaterialTheme.typography.titleMedium
            )
            Text(apkMessage, style = MaterialTheme.typography.bodyMedium)
            approvedApkVersion?.let {
                Text("Approved version · $it", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            apk.optString("releaseNotes").takeIf { it.isNotBlank() && it != "null" }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall)
            }
            if (approvedApkAvailable) {
                Button(
                    enabled = connected && !busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp),
                    onClick = {
                        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
                            context.startActivity(
                                Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + context.packageName)
                                )
                            )
                        } else scope.launch {
                            busy = true
                            error = ""
                            try {
                                val file = installer.downloadAndValidate(JSONObject(apk.toString())) { stage ->
                                    save(JSONObject(state.toString()).put("localApkStage", stage))
                                }
                                save(JSONObject(state.toString()).put("localApkStage", "awaiting-user-confirmation"))
                                context.startActivity(installer.installationIntent(file))
                            } catch (failure: Exception) {
                                error = failure.message ?: "APK update failed."
                                save(JSONObject(state.toString()).put("localApkStage", "failed").put("localApkError", error))
                            } finally {
                                busy = false
                            }
                        }
                    }
                ) { Text("Update Android app") }
            }
            state.optString("localApkStage").takeIf { it.isNotBlank() && it != "null" }?.let {
                Text("Last installation step · " + it.replace('-', ' '), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        UpdateSection(
            title = "Aharane server",
            subtitle = "Runtime",
            status = when {
                runtimeAvailable -> "UPDATE READY"
                connected -> "CHECKED"
                else -> "NOT CHECKED"
            }
        ) {
            serverVersion?.let { Text("Running version · $it", style = MaterialTheme.typography.bodyMedium) }
            approvedServerVersion?.let { Text("Approved version · $it", style = MaterialTheme.typography.bodyMedium) }
            Text(runtimeMessage, style = MaterialTheme.typography.bodyMedium)
            runtime.optString("releaseNotes").takeIf { it.isNotBlank() && it != "null" }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall)
            }
            if (operation != null) {
                Text(
                    "Update operation · " + operationStatus.replace('-', ' ') +
                        operation.optString("error").takeIf { it.isNotBlank() && it != "null" }?.let { "\n$it" }.orEmpty(),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall
                )
            }
            if (runtimeAvailable) {
                OutlinedButton(
                    enabled = connected && !busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp),
                    onClick = { confirmRuntime = true }
                ) { Text("Review server update") }
            }
        }

        UpdateSection(
            title = "Library definitions",
            subtitle = "Engines and Nodes",
            status = when {
                savedCatalogue != null -> "SAVED"
                connected -> "NOT SYNCED"
                else -> "OFFLINE"
            }
        ) {
            savedCatalogue?.let {
                Text("Saved catalogue · " + it.take(12), style = MaterialTheme.typography.bodyMedium)
            } ?: Text(
                "No Library catalogue has been saved on this device yet.",
                style = MaterialTheme.typography.bodyMedium
            )
            serverCatalogue?.let {
                Text("Server catalogue · " + it.take(12), style = MaterialTheme.typography.bodyMedium)
            } ?: Text(
                if (connected) "The server has not published a catalogue version."
                else "Connect to check the latest catalogue.",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall
            )
            Text(
                "Compatible Engine and Node definitions sync without restarting your server.",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall
            )
        }

        Spacer(Modifier.height(8.dp))
    }

    if (confirmRuntime) AlertDialog(
        onDismissRequest = { confirmRuntime = false },
        title = { Text("Apply approved server update?") },
        text = {
            Text("The Aharane server may restart and WhatsApp connections may briefly reconnect. Cached chats remain readable.")
        },
        confirmButton = {
            TextButton(onClick = {
                confirmRuntime = false
                val runtimeRelease = state.optJSONObject("runtime") ?: return@TextButton
                scope.launch {
                    busy = true
                    error = ""
                    try {
                        val requestId = UUID.randomUUID().toString()
                        save(JSONObject(state.toString()).put("runtimeRequestId", requestId))
                        val response = repository.applyRuntimeUpdate(runtimeRelease.getString("releaseId"), requestId)
                        save(JSONObject(state.toString()).put("operation", response.getJSONObject("operation")))
                        refresh(false)
                    } catch (failure: Exception) {
                        error = failure.message ?: "Server update failed. Refresh status before retrying."
                    } finally {
                        busy = false
                    }
                }
            }) { Text("Update server") }
        },
        dismissButton = {
            TextButton(onClick = { confirmRuntime = false }) { Text("Cancel") }
        }
    )
}

@Composable
private fun UpdateSection(
    title: String,
    subtitle: String,
    status: String,
    content: @Composable ColumnScope.() -> Unit
) {
    Card(Modifier.fillMaxWidth()) {
        Column(
            Modifier.fillMaxWidth().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(title, style = MaterialTheme.typography.titleMedium)
                    Text(subtitle, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
                }
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = MaterialTheme.shapes.large
                ) {
                    Text(
                        status,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.labelSmall
                    )
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            content()
        }
    }
}
