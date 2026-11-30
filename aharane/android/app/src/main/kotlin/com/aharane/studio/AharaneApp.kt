package com.aharane.studio

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.graphics.BitmapFactory
import android.os.Build
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.Manifest
import android.content.pm.PackageManager
import android.provider.OpenableColumns
import android.widget.MediaController
import android.widget.Toast
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.core.content.FileProvider
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.viewinterop.AndroidView
import com.aharane.studio.core.design.*
import com.aharane.studio.core.media.AudioWaveformDecoder
import com.aharane.studio.core.media.VoiceNoteRecorder
import com.aharane.studio.core.model.ChatAccount
import com.aharane.studio.core.model.ChatSummary
import com.aharane.studio.core.model.ChatMessage
import com.aharane.studio.core.model.ChatFilter
import com.aharane.studio.core.model.DesignPreviewFixtures
import com.aharane.studio.core.model.MessageDirection
import com.aharane.studio.core.model.MessageKind
import com.aharane.studio.core.model.MessageStatus
import com.aharane.studio.core.network.AharaneConnectionManager
import com.aharane.studio.core.network.AharaneApiException
import com.aharane.studio.core.storage.EncryptedMediaCache
import com.aharane.studio.core.storage.ChatSyncScheduler
import com.aharane.studio.core.storage.LocalChatRepository
import com.aharane.studio.core.storage.EncryptedWorkspaceStore
import com.aharane.studio.core.storage.WorkspaceSyncService
import com.aharane.studio.core.storage.WorkspaceSyncScheduler
import com.aharane.studio.features.chats.ChatAppearanceStore
import com.aharane.studio.core.notifications.AharaneNotificationScheduler
import com.aharane.studio.core.network.AharaneRepository
import com.aharane.studio.core.network.AharaneUpdatePackage
import com.aharane.studio.core.network.EditorDiagnostic
import com.aharane.studio.core.network.EditorDiagnosticsResult
import com.aharane.studio.core.network.ServerAccountState
import com.aharane.studio.core.network.ServerActivityEntry
import com.aharane.studio.core.network.ServerEnvironmentValue
import com.aharane.studio.core.network.ServerFileEntry
import com.aharane.studio.core.network.ServerFileTree
import com.aharane.studio.core.network.ServerOwnerSettings
import com.aharane.studio.core.network.ServerRuntimeSnapshot
import com.aharane.studio.core.network.ServerStorageSnapshot
import com.aharane.studio.core.network.ServerMessageMetrics
import com.aharane.studio.core.navigation.MainDestination
import com.aharane.studio.features.chats.ChatsScreen
import com.aharane.studio.features.notes.EncryptedNotesStore
import com.aharane.studio.features.chats.ConversationScreen
import com.aharane.studio.features.chats.StickerEntry
import com.aharane.studio.features.chats.StickerLibrary
import com.aharane.studio.features.chats.validateWebpStickerPayload
import com.aharane.studio.features.chats.MAX_WEBP_STICKER_BYTES
import com.aharane.studio.features.commands.VisualCommandBuilderScreen
import com.aharane.studio.features.configuration.ConfigurationScreen
import com.aharane.studio.features.connection.ConnectionScreen
import com.aharane.studio.features.connection.WhatsAppPairingScreen
import com.aharane.studio.features.environment.EnvironmentScreen
import com.aharane.studio.features.environment.EnvironmentValue
import com.aharane.studio.features.files.CodeEditorScreen
import com.aharane.studio.features.files.FilesScreen
import com.aharane.studio.features.files.EngineLibraryScreen
import com.aharane.studio.features.files.StudioEditorDocument
import com.aharane.studio.features.files.StudioFileEntry
import com.aharane.studio.features.home.HomeScreen
import com.aharane.studio.features.more.MoreScreen
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale

private fun userFacingServerError(message: String): String {
    if (message.contains("left the composition", ignoreCase = true) &&
        message.contains("coroutine", ignoreCase = true)
    ) {
        return "A chat action was interrupted while the conversation changed. Please try again."
    }
    return message
}

@Composable
fun AharaneApp(
    connectionManager: AharaneConnectionManager,
    previewMode: Boolean = false,
    notificationAccount: String? = null,
    notificationJid: String? = null,
    notificationRequestId: Long = 0L,
    onNotificationHandled: () -> Unit = {},
    themeMode: String,
    onThemeModeChanged: (String) -> Unit,
    accentColor: String,
    onAccentColorChanged: (String) -> Unit,
    interfaceSize: String,
    onInterfaceSizeChanged: (String) -> Unit,
    cornerStyle: String,
    onCornerStyleChanged: (String) -> Unit,
    rowSpacing: String,
    onRowSpacingChanged: (String) -> Unit,
    editorTheme: String,
    onEditorThemeChanged: (String) -> Unit,
    editorFontSize: Int,
    onEditorFontSizeChanged: (Int) -> Unit,
    chatMessageSize: Int,
    onChatMessageSizeChanged: (Int) -> Unit,
    launcherIcon: String,
    onLauncherIconChanged: (String) -> Unit,
    editorLineNumbers: Boolean,
    onEditorLineNumbersChanged: (Boolean) -> Unit,
    appLockEnabled: Boolean = false
) {
    val context = LocalContext.current
    val motionEnabled = LocalStudioMotionEnabled.current
    val connectionScope = rememberCoroutineScope()
    val repository = remember(connectionManager) { AharaneRepository(connectionManager) }
    val chatAppearanceStore = remember(context, previewMode) { ChatAppearanceStore(context.applicationContext, previewMode) }
    val encryptedMediaCache = remember(context) { EncryptedMediaCache(context.applicationContext) }
    val workspaceStore = remember(context) { EncryptedWorkspaceStore(context.applicationContext) }
    var workspaceRevision by remember { mutableIntStateOf(0) }
    var chatAppearanceRevision by remember { mutableIntStateOf(0) }
    var localChatRepository by remember { mutableStateOf<LocalChatRepository?>(null) }
    var localChatStorageError by remember { mutableStateOf("") }
    var syncingAllChats by remember { mutableStateOf(false) }
    var mediaOutboxRevision by remember { mutableIntStateOf(0) }
    // A network failure leaves messages queued. This tick re-runs the outbox flush after a pause so they
    // retry on their own even when nothing else changes (connection state and chat list can stay the same).
    var outboxRetryTick by remember { mutableIntStateOf(0) }
    val outboxRetryScheduled = remember { java.util.concurrent.atomic.AtomicBoolean(false) }
    fun scheduleOutboxRetry() {
        if (!outboxRetryScheduled.compareAndSet(false, true)) return
        connectionScope.launch {
            try {
                delay(15_000)
            } finally {
                outboxRetryScheduled.set(false)
            }
            outboxRetryTick += 1
        }
    }

    LaunchedEffect(context) {
        try {
            val local = withContext(Dispatchers.IO) { LocalChatRepository(context.applicationContext) }
            // A process that died while sending leaves a durable SENDING row.
            // Move it to FAILED before any automatic flush so retries reuse its
            // original server idempotency key instead of creating a new message.
            withContext(Dispatchers.IO) {
                local.resetInterruptedOutgoingMessages()
                local.resetInterruptedOutgoingMedia()
            }
            localChatRepository = local
            localChatStorageError = ""
        } catch (error: Exception) {
            localChatStorageError = error.message ?: "Encrypted chat storage is unavailable."
        }
    }

    val hasLocalSession = remember(connectionManager, previewMode) {
        !previewMode && connectionManager.hasSavedSession()
    }
    var authenticated by remember(previewMode, hasLocalSession) { mutableStateOf(previewMode || hasLocalSession) }
    var restoringSession by remember(connectionManager, previewMode) {
        mutableStateOf(!previewMode && connectionManager.hasSavedSession())
    }
    LaunchedEffect(authenticated, previewMode) {
        when {
            previewMode -> Unit
            authenticated -> ChatSyncScheduler.schedule(context)
            else -> ChatSyncScheduler.cancel(context)
        }
    }
    var connectionUrl by rememberSaveable { mutableStateOf(connectionManager.savedStudioUrl) }
    var connectionPassword by remember { mutableStateOf("") }
    var serverVerified by remember { mutableStateOf(false) }
    var connectionBusy by remember { mutableStateOf(false) }
    var setupRequired by remember { mutableStateOf(false) }
    var connectionError by remember { mutableStateOf("") }

    LaunchedEffect(connectionManager, connectionUrl, restoringSession) {
        if (!restoringSession) return@LaunchedEffect
        // A saved local session opens cached content immediately; network validation stays in the background.
        authenticated = true
        connectionBusy = true
        try {
            if (connectionManager.restoreSession()) {
                authenticated = true
            } else if (connectionManager.api?.hasSavedSession() == true) {
                // The encrypted session is still valid locally; don't perform a second
                // network probe just because the server is temporarily unreachable.
                authenticated = true
                connectionError = "Offline access · showing content saved on this phone."
            } else {
                val result = connectionManager.connect(connectionUrl)
                val auth = result.optJSONObject("auth") ?: JSONObject()
                serverVerified = true
                setupRequired = auth.optBoolean("setupRequired")
                connectionUrl = connectionManager.savedStudioUrl
                authenticated = false
            }
        } catch (error: Exception) {
            if (connectionManager.hasSavedSession()) {
                authenticated = true
                connectionError = "Offline access · showing chats saved on this phone."
            } else {
                connectionError = error.message ?: "Could not restore your Aharane session."
            }
        } finally {
            restoringSession = false
            connectionBusy = false
        }
    }

    if (!authenticated) {
        LaunchedEffect(connectionManager, connectionUrl) {
            if (connectionUrl.isNotBlank() && connectionManager.api == null) {
                connectionBusy = true
                try {
                    val result = connectionManager.connect(connectionUrl)
                    val auth = result.optJSONObject("auth") ?: JSONObject()
                    serverVerified = true
                    setupRequired = auth.optBoolean("setupRequired")
                    connectionUrl = connectionManager.savedStudioUrl
                    if (connectionManager.api?.hasSavedSession() == true) {
                        runCatching {
                            connectionManager.api?.get("status")
                            authenticated = true
                        }.onFailure {
                            // Only a previously saved, Keystore-protected session may unlock local chat history offline.
                            authenticated = true
                            connectionError = "Offline access · showing chats saved on this phone."
                        }
                    }
                } catch (error: Exception) {
                    if (connectionManager.api?.hasSavedSession() == true) {
                        authenticated = true
                        connectionError = "Offline access · showing chats saved on this phone."
                    } else {
                        connectionError = error.message ?: "Could not reach your Aharane server."
                        serverVerified = false
                    }
                } finally {
                    connectionBusy = false
                }
            }
        }

        ConnectionScreen(
            studioUrl = connectionUrl,
            password = connectionPassword,
            serverVerified = serverVerified,
            busy = connectionBusy,
            errorMessage = connectionError,
            setupRequired = setupRequired,
            onStudioUrlChange = {
                connectionUrl = it
                serverVerified = false
                setupRequired = false
                connectionError = ""
            },
            onPasswordChange = { connectionPassword = it },
            onConnect = {
                connectionScope.launch {
                    connectionBusy = true
                    connectionError = ""
                    try {
                        val result = connectionManager.connect(connectionUrl)
                        val auth = result.optJSONObject("auth") ?: JSONObject()
                        serverVerified = true
                        setupRequired = auth.optBoolean("setupRequired")
                        connectionUrl = connectionManager.savedStudioUrl
                        if (connectionManager.api?.hasSavedSession() == true) {
                            runCatching {
                                connectionManager.api?.get("status")
                                authenticated = true
                            }
                        }
                    } catch (error: Exception) {
                        connectionError = error.message ?: "Could not connect to this Aharane server."
                        serverVerified = false
                    } finally {
                        connectionBusy = false
                    }
                }
            },
            onSignIn = {
                connectionScope.launch {
                    connectionBusy = true
                    connectionError = ""
                    try {
                        connectionManager.login(connectionPassword)
                        connectionPassword = ""
                        authenticated = true
                        setupRequired = false
                    } catch (error: Exception) {
                        connectionError = error.message ?: "Sign-in failed."
                    } finally {
                        connectionBusy = false
                    }
                }
            },
            onUseDifferentServer = {
                connectionManager.forgetServer()
                connectionUrl = ""
                connectionPassword = ""
                serverVerified = false
                setupRequired = false
                connectionError = ""
            }
        )
        return
    }

    var destinationName by rememberSaveable { mutableStateOf(MainDestination.HOME.name) }
    var accountName by rememberSaveable { mutableStateOf(ChatAccount.PRIVATE.name) }
    var filterName by rememberSaveable { mutableStateOf(ChatFilter.ALL.name) }
    var editorOpen by rememberSaveable { mutableStateOf(false) }
    var editorFromConfiguration by rememberSaveable { mutableStateOf(false) }
    var configurationOpen by rememberSaveable { mutableStateOf(false) }
    var commandBuilderOpen by rememberSaveable { mutableStateOf(false) }
    var engineLibraryOpen by rememberSaveable { mutableStateOf(false) }
    var morePage by rememberSaveable { mutableStateOf("more") }
    var activeConversation by remember { mutableStateOf<ChatSummary?>(null) }
    var activeEditorPath by rememberSaveable { mutableStateOf<String?>(null) }
    var fileDirectory by rememberSaveable { mutableStateOf("") }

    var runtime by remember { mutableStateOf<ServerRuntimeSnapshot?>(null) }
    var serverReachable by remember { mutableStateOf(false) }
    var owners by remember { mutableStateOf(ServerOwnerSettings()) }
    var environmentRows by remember { mutableStateOf<List<ServerEnvironmentValue>>(emptyList()) }
    var aiReplyAvailable by remember { mutableStateOf(false) }
    var previewEnvironmentValues by remember {
        mutableStateOf(
            listOf(
                EnvironmentValue("BOT_NAME", "Aharane Preview", valueType = "string"),
                EnvironmentValue("PRIVATE_PREFIX", ".", readOnly = true, valueType = "string"),
                EnvironmentValue("PUBLIC_PREFIX", "!", readOnly = true, valueType = "string"),
                EnvironmentValue("AUTO_READ", "false", valueType = "boolean"),
                EnvironmentValue("SHOW_TYPING", "true", valueType = "boolean"),
                EnvironmentValue("COMMAND_COOLDOWN", "3", valueType = "number"),
                EnvironmentValue("WELCOME_MESSAGE", "Welcome to Aharane Preview!", valueType = "string")
            )
        )
    }
    var activityRows by remember { mutableStateOf<List<ServerActivityEntry>>(emptyList()) }
    var storageSnapshot by remember { mutableStateOf<ServerStorageSnapshot?>(null) }
    var messageMetrics by remember { mutableStateOf<ServerMessageMetrics?>(null) }
    var serverFiles by remember { mutableStateOf<List<ServerFileEntry>>(emptyList()) }
    var fileDraft by remember { mutableStateOf<ServerFileTree?>(null) }
    var packageLibraryLoaded by remember(previewMode) { mutableStateOf(false) }
    var updatePackages by remember(previewMode) {
        mutableStateOf(
            if (previewMode) listOf(
                AharaneUpdatePackage(
                    updateId = "preview-demo-package",
                    filename = "aharane-preview-update.zip",
                    sizeBytes = 1_245_000L,
                    status = "validated",
                    version = "2.4.0",
                    createdAt = "Preview sample",
                    validatedAt = "Preview sample",
                    fileCount = 148
                )
            ) else emptyList()
        )
    }
    var updateStatus by remember { mutableStateOf(JSONObject()) }
    var packageProgressLabel by remember { mutableStateOf("") }
    var packageProgress by remember { mutableFloatStateOf(0f) }
    var packageError by remember { mutableStateOf("") }
    var activePackageId by remember { mutableStateOf<String?>(null) }
    val chatsByAccount = remember { mutableStateMapOf<ChatAccount, List<ChatSummary>>() }
    var showIndividualChats by remember { mutableStateOf(true) }
    var showGroupChats by remember { mutableStateOf(true) }
    var starredPreviews by remember { mutableStateOf<List<String>>(emptyList()) }
    var chatAppearance by remember { mutableStateOf(chatAppearanceStore.resolve(null).toJson()) }
    val messagesByConversation = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, List<ChatMessage>>() }
    val activeMessages = activeConversation?.key?.let { messagesByConversation[it] }.orEmpty()
    fun publishMessages(key: com.aharane.studio.core.model.ConversationKey, rows: List<ChatMessage>) {
        // Room is authoritative when secure storage is available. Delayed one-shot
        // reads cannot overwrite its observable snapshot.
        if (localChatRepository == null) messagesByConversation[key] = rows.filter { it.key == key }
    }
    val olderPagesByConversation = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, Boolean>() }
    val loadingOlderByConversation = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, Boolean>() }
    val localHistoryLoaded = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, Boolean>() }
    val localHistoryErrors = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, String>() }
    val syncErrors = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, String>() }
    val syncInProgress = remember { mutableStateMapOf<com.aharane.studio.core.model.ConversationKey, Boolean>() }
    val hasOlderMessages = activeConversation?.key?.let { olderPagesByConversation[it] } ?: false
    val loadingOlderMessages = activeConversation?.key?.let { loadingOlderByConversation[it] } ?: false
    var editorDiagnosticsByPath by remember { mutableStateOf<Map<String, EditorDiagnosticsResult>>(emptyMap()) }
    var editorDiagnosticsStateByPath by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var editorDiagnosticRequestId by remember { mutableIntStateOf(0) }
    var conversationSearchResults by remember { mutableStateOf<List<ChatMessage>?>(null) }
    var conversationSearchRequestId by remember { mutableIntStateOf(0) }
    var inboxMessageSearchResults by remember { mutableStateOf<List<ChatMessage>>(emptyList()) }
    var inboxSearchRequestId by remember { mutableIntStateOf(0) }
    var serverError by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    val previewMessages = remember { mutableStateListOf<ChatMessage>().apply {
        if (previewMode) addAll(DesignPreviewFixtures.messages)
    } }
    val editorDocuments = remember { mutableStateListOf<StudioEditorDocument>() }

    LaunchedEffect(localChatRepository, previewMode) {
        val local = localChatRepository ?: return@LaunchedEffect
        if (previewMode) return@LaunchedEffect
        kotlinx.coroutines.coroutineScope {
            ChatAccount.values().forEach { account ->
                launch {
                    try {
                        local.observeConversations(account).collect { rows -> chatsByAccount[account] = rows }
                    } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
                    catch (failure: Exception) {
                        localChatStorageError = failure.message ?: "Could not open saved conversations."
                    }
                }
            }
        }
    }

    com.aharane.studio.core.library.LibraryCatalogueAutoSync(
        repository, enabled = authenticated && serverReachable && !previewMode
    )

    var pairingAccount by remember { mutableStateOf<ChatAccount?>(null) }
    var pairingCode by remember { mutableStateOf("") }
    var pairingMethod by rememberSaveable { mutableStateOf("pin") }
    var pairingQrValue by remember { mutableStateOf("") }
    var pairingQrRequested by remember { mutableStateOf(false) }
    var pairingLoading by remember { mutableStateOf(false) }
    var pairingError by remember { mutableStateOf("") }
    var pairingAttemptStarted by remember { mutableStateOf(false) }
    var accountControlTarget by remember { mutableStateOf<ChatAccount?>(null) }
    var fileDialogMode by remember { mutableStateOf("") }
    var fileDialogName by remember { mutableStateOf("") }
    var fileDialogError by remember { mutableStateOf("") }
    var selectedFile by remember { mutableStateOf<ServerFileEntry?>(null) }
    var pendingDeletePaths by remember { mutableStateOf<List<String>>(emptyList()) }
    var pendingMovePaths by remember { mutableStateOf<List<String>>(emptyList()) }
    var pendingExportBytes by remember { mutableStateOf<ByteArray?>(null) }
    var mediaImage by remember { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var mediaTitle by remember { mutableStateOf("") }
    var sharedMediaFile by remember { mutableStateOf<File?>(null) }
    var mediaMessageError by remember { mutableStateOf("") }
    var mediaVideoFile by remember { mutableStateOf<File?>(null) }
    var viewOnceVideoFile by remember { mutableStateOf<File?>(null) }
    var inlineMediaPreviews by remember { mutableStateOf<Map<String, androidx.compose.ui.graphics.ImageBitmap>>(emptyMap()) }
    var inlineMediaPreviewErrors by remember { mutableStateOf<Set<String>>(emptySet()) }
    var audioFiles by remember { mutableStateOf<Map<String, File>>(emptyMap()) }
    var audioWaveforms by remember { mutableStateOf<Map<String, List<Float>>>(emptyMap()) }
    var audioLoading by remember { mutableStateOf<Set<String>>(emptySet()) }
    var audioErrors by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var animatedMediaFiles by remember { mutableStateOf<Map<String, File>>(emptyMap()) }
    var videoFiles by remember { mutableStateOf<Map<String, File>>(emptyMap()) }
    var videoLoading by remember { mutableStateOf<Set<String>>(emptySet()) }
    var videoErrors by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var pendingMediaDownload by remember { mutableStateOf<ByteArray?>(null) }
    var pendingMediaDownloadName by remember { mutableStateOf("attachment") }
    val openedViewOnceIds = remember { mutableStateListOf<String>() }
    var voiceRecorder by remember { mutableStateOf<VoiceNoteRecorder?>(null) }
    var voiceRecording by remember { mutableStateOf(false) }
    var pendingVoiceStart by remember { mutableStateOf(false) }

    fun startVoiceRecording() {
        if (activeConversation == null) return
        try {
            val recorder = VoiceNoteRecorder(context)
            recorder.start()
            voiceRecorder = recorder
            voiceRecording = true
            Toast.makeText(context, "Recording voice note. Tap the microphone again to send.", Toast.LENGTH_SHORT).show()
        } catch (error: Exception) {
            voiceRecorder = null
            voiceRecording = false
            Toast.makeText(context, error.message ?: "Could not start voice recording.", Toast.LENGTH_LONG).show()
        }
    }

    suspend fun refreshConversationIncrementally(conversation: ChatSummary): List<ChatMessage> {
        val local = localChatRepository
        var cursor = local?.newestCursor(conversation.key)
            ?: LocalChatRepository.MessageCursor(0L, "")
        var page = repository.syncMessages(
            conversation,
            afterMillis = cursor.timestampMillis,
            afterMessageId = cursor.messageId,
            limit = 200
        )
        val received = mutableListOf<ChatMessage>()
        var rounds = 0
        do {
            received += page.messages + page.updatedPolls
            val queuedMediaBeforeSync = local?.outgoingMediaMessages(conversation.key).orEmpty()
            local?.saveMessages(conversation, page.messages + page.updatedPolls, if (cursor.timestampMillis == 0L) page.hasOlder else null)
            val newlyReconciledMedia = queuedMediaBeforeSync.filter { queued ->
                !queued.remoteMessageId.isNullOrBlank() && page.messages.any { it.messageId == queued.remoteMessageId }
            }
            newlyReconciledMedia.forEach { queued ->
                withContext(Dispatchers.IO) {
                    runCatching {
                        encryptedMediaCache.delete(conversation.key.account.apiValue, conversation.key.jid, queued.clientMessageId)
                    }
                }
            }
            local?.applyDeletedMessages(conversation.key, page.deletedMessageIds)
            local?.applyRemoteDeletedMessages(
                conversation.key,
                page.remoteDeletedMessages.map { it.messageId to it.deletedAtMillis }
            )
            val next = page.messages.maxWithOrNull(compareBy<ChatMessage> { it.timestampMillis }.thenBy { it.messageId })
            if (next != null && cursor.timestampMillis > 0L &&
                (next.timestampMillis < cursor.timestampMillis ||
                    (next.timestampMillis == cursor.timestampMillis && next.messageId <= cursor.messageId))) break
            if (next != null) cursor = LocalChatRepository.MessageCursor(next.timestampMillis, next.messageId)
            rounds += 1
            if (!page.hasNewer || page.messages.isEmpty() || rounds >= 5) break
            page = repository.syncMessages(
                conversation,
                afterMillis = cursor.timestampMillis,
                afterMessageId = cursor.messageId,
                limit = 200
            )
        } while (true)
        return local?.messages(conversation.key)
            ?: (messagesByConversation[conversation.key].orEmpty() + received).distinctBy { it.messageId }.sortedBy { it.timestampMillis }
    }

    suspend fun flushQueuedTextMessage(conversation: ChatSummary, clientMessageId: String) {
        val local = localChatRepository ?: return
        val queued = local.outgoingMessage(conversation.key, clientMessageId) ?: return
        if (queued.state == "SENT" || queued.state == "SENDING") return

        local.updateOutgoingMessage(conversation.key, clientMessageId, "SENDING", null)
        if (activeConversation?.key == conversation.key) {
            publishMessages(conversation.key, local.messages(conversation.key))
        }

        val messages = local.messages(conversation.key)
        val quoted = queued.quotedMessageId?.let { id ->
            messages.firstOrNull { it.messageId == id && it.key == conversation.key }
        }
        val remoteMessageId = try {
            repository.sendText(conversation, queued.text, quoted, clientMessageId)
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) {
                // The screen or effect that started this send went away. The message was not rejected,
                // so it goes back in the queue (same idempotency key) instead of being marked FAILED.
                withContext(kotlinx.coroutines.NonCancellable) {
                    local.updateOutgoingMessage(conversation.key, clientMessageId, "PENDING", null)
                }
                throw error
            }
            if (error is java.io.IOException) {
                // No usable connection (timeout, DNS, refused). Keep it queued; it is retried automatically.
                local.updateOutgoingMessage(
                    conversation.key, clientMessageId, "PENDING",
                    "Waiting for a connection. This message will send automatically."
                )
                scheduleOutboxRetry()
                if (activeConversation?.key == conversation.key) {
                    publishMessages(conversation.key, local.messages(conversation.key))
                }
                return
            }
            val uncertain = (error as? AharaneApiException)?.statusCode == 409
            val explanation = if (uncertain) {
                "WhatsApp delivery is uncertain: the server may already have received this message. Aharane did not resend it to avoid a duplicate. Check the conversation before retrying."
            } else {
                error.message ?: "The message could not be sent. Retry will reuse the same message ID."
            }
            local.updateOutgoingMessage(conversation.key, clientMessageId, "FAILED", explanation)
            if (activeConversation?.key == conversation.key) {
                publishMessages(conversation.key, local.messages(conversation.key))
            }
            return
        }

        local.updateOutgoingMessage(
            conversation.key, clientMessageId, "SENT", null,
            remoteMessageId.takeIf { it.isNotBlank() }
        )
        if (activeConversation?.key == conversation.key) {
            publishMessages(conversation.key, local.messages(conversation.key))
            runCatching { refreshConversationIncrementally(conversation) }
                .onSuccess { publishMessages(conversation.key, it) }
                .onFailure { serverError = it.message ?: "Message sent; refreshing history is unavailable." }
        }
    }

    suspend fun flushQueuedMediaMessage(conversation: ChatSummary, clientMessageId: String) {
        val local = localChatRepository ?: return
        val queued = local.outgoingMediaMessage(conversation.key, clientMessageId) ?: return
        if (queued.state == "SENT" || queued.state == "SENDING") return
        local.updateOutgoingMedia(conversation.key, clientMessageId, "SENDING", null)
        if (activeConversation?.key == conversation.key) publishMessages(conversation.key, local.messages(conversation.key))

        val bytes = try {
            withContext(Dispatchers.IO) {
                encryptedMediaCache.read(
                    conversation.key.account.apiValue, conversation.key.jid, clientMessageId,
                    queued.cachePath, queued.cacheSha256
                )
            }
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) {
                withContext(kotlinx.coroutines.NonCancellable) {
                    local.updateOutgoingMedia(conversation.key, clientMessageId, "PENDING", null)
                }
                throw error
            }
            // A missing or tampered protected copy will not fix itself, so this is a real failure, not a retry.
            local.updateOutgoingMedia(
                conversation.key, clientMessageId, "FAILED",
                "The protected copy of this attachment could not be read, so it was not sent."
            )
            if (activeConversation?.key == conversation.key) publishMessages(conversation.key, local.messages(conversation.key))
            return
        }
        val remoteMessageId = try {
            repository.sendMedia(
                conversation, bytes, queued.mimeType, queued.fileName, queued.caption,
                isVoiceNote = queued.isVoiceNote,
                durationSeconds = queued.durationSeconds,
                clientMessageId = clientMessageId
            )
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) {
                withContext(kotlinx.coroutines.NonCancellable) {
                    local.updateOutgoingMedia(conversation.key, clientMessageId, "PENDING", null)
                }
                throw error
            }
            if (error is java.io.IOException) {
                local.updateOutgoingMedia(
                    conversation.key, clientMessageId, "PENDING",
                    "Waiting for a connection. This attachment will send automatically."
                )
                scheduleOutboxRetry()
                if (activeConversation?.key == conversation.key) publishMessages(conversation.key, local.messages(conversation.key))
                return
            }
            val uncertain = (error as? AharaneApiException)?.statusCode == 409
            val explanation = if (uncertain) {
                "WhatsApp delivery is uncertain. Aharane did not resend this attachment to avoid a duplicate. Check the conversation before retrying."
            } else {
                error.message ?: "The attachment could not be sent. Retry will reuse the same message ID."
            }
            local.updateOutgoingMedia(conversation.key, clientMessageId, "FAILED", explanation)
            if (activeConversation?.key == conversation.key) publishMessages(conversation.key, local.messages(conversation.key))
            return
        }

        local.updateOutgoingMedia(
            conversation.key, clientMessageId, "SENT", null,
            remoteMessageId.takeIf { it.isNotBlank() }
        )
        if (activeConversation?.key == conversation.key) {
            publishMessages(conversation.key, local.messages(conversation.key))
            runCatching { refreshConversationIncrementally(conversation) }
                .onSuccess { publishMessages(conversation.key, it) }
                .onFailure { serverError = it.message ?: "Attachment sent; refreshing history is unavailable." }
        }
    }

    suspend fun enqueueOutgoingMedia(
        conversation: ChatSummary,
        bytes: ByteArray,
        mimeType: String,
        fileName: String,
        caption: String = "",
        isVoiceNote: Boolean = false,
        durationSeconds: Int = 0,
        quotedMessageId: String? = null
    ): String {
        val local = localChatRepository ?: error("Encrypted offline chat storage is unavailable.")
        require(bytes.isNotEmpty() && bytes.size <= 24 * 1024 * 1024) {
            "WhatsApp attachments are limited to 24 MB in Aharane."
        }
        val clientMessageId = java.util.UUID.randomUUID().toString().replace("-", "")
        val cacheRecord = withContext(Dispatchers.IO) {
            encryptedMediaCache.store(
                conversation.key.account.apiValue, conversation.key.jid, clientMessageId, bytes
            )
        }
        try {
            local.enqueueMediaMessage(
                conversation, mimeType, fileName, caption, quotedMessageId, cacheRecord,
                isVoiceNote, durationSeconds, clientMessageId
            )
        } catch (error: Exception) {
            withContext(Dispatchers.IO) {
                encryptedMediaCache.delete(conversation.key.account.apiValue, conversation.key.jid, clientMessageId)
            }
            throw error
        }
        publishMessages(conversation.key, local.messages(conversation.key))
        mediaOutboxRevision += 1
        return clientMessageId
    }

    fun stopAndSendVoiceNote() {
        val active = voiceRecorder ?: return
        val conversation = activeConversation ?: return
        val recorded = try {
            active.stop()
        } catch (error: Exception) {
            voiceRecorder = null
            voiceRecording = false
            Toast.makeText(context, error.message ?: "Voice recording was too short.", Toast.LENGTH_LONG).show()
            return
        }
        voiceRecorder = null
        voiceRecording = false
        if (previewMode || localChatRepository == null) {
            recorded.file.delete()
            Toast.makeText(context, "Encrypted local chat storage is unavailable; voice note was not kept.", Toast.LENGTH_SHORT).show()
            return
        }
        connectionScope.launch {
            try {
                val bytes = withContext(Dispatchers.IO) { recorded.file.readBytes() }
                enqueueOutgoingMedia(
                    conversation, bytes, "audio/ogg", "voice-note.ogg", "",
                    isVoiceNote = true, durationSeconds = recorded.durationSeconds
                )
                if (authenticated && !previewMode && serverReachable) {
                    chatsByAccount[conversation.key.account] = localChatRepository?.saveConversations(repository.chats(conversation.key.account))
                        ?: chatsByAccount[conversation.key.account].orEmpty()
                }
                Toast.makeText(context, "Voice note saved to the encrypted outbox.", Toast.LENGTH_SHORT).show()
            } catch (error: Exception) {
                Toast.makeText(context, error.message ?: "Voice note could not be queued.", Toast.LENGTH_LONG).show()
            } finally {
                recorded.file.delete()
            }
        }
    }

    val microphonePermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        pendingVoiceStart = false
        if (granted) startVoiceRecording()
        else Toast.makeText(context, "Microphone permission is required to record a voice note.", Toast.LENGTH_LONG).show()
    }

    val activeTemporaryMediaFiles by rememberUpdatedState(
        audioFiles.values.toList() + animatedMediaFiles.values.toList() + videoFiles.values.toList()
    )
    DisposableEffect(activeConversation) {
        onDispose {
            voiceRecorder?.cancel()
            voiceRecorder = null
            voiceRecording = false
            activeTemporaryMediaFiles.distinct().forEach { it.delete() }
            audioFiles = emptyMap()
            audioWaveforms = emptyMap()
            audioLoading = emptySet()
            audioErrors = emptyMap()
            animatedMediaFiles = emptyMap()
            videoFiles = emptyMap()
            videoLoading = emptySet()
            videoErrors = emptyMap()
            inlineMediaPreviews = emptyMap()
            inlineMediaPreviewErrors = emptySet()
        }
    }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    val zipExportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/zip")
    ) { uri ->
        val bytes = pendingExportBytes
        pendingExportBytes = null
        if (uri != null && bytes != null) {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    ?: error("Could not open the selected destination.")
            }.onSuccess {
                Toast.makeText(context, "ZIP saved.", Toast.LENGTH_SHORT).show()
            }.onFailure {
                Toast.makeText(context, it.message ?: "Could not save ZIP.", Toast.LENGTH_LONG).show()
            }
        }
    }

    val downloadMediaLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/octet-stream")
    ) { uri ->
        val bytes = pendingMediaDownload
        pendingMediaDownload = null
        if (uri != null && bytes != null) {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    ?: error("Could not save the selected attachment.")
            }.onSuccess {
                Toast.makeText(context, "Attachment saved.", Toast.LENGTH_SHORT).show()
            }.onFailure {
                Toast.makeText(context, it.message ?: "Could not save this attachment.", Toast.LENGTH_LONG).show()
            }
        }
    }

    val uploadLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null && previewMode) {
            Toast.makeText(context, "Preview mode does not upload files to a server.", Toast.LENGTH_SHORT).show()
        } else if (uri != null && authenticated && serverReachable && !previewMode) {
            connectionScope.launch {
                try {
                    val name = queryDisplayName(context, uri)
                    val bytes = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                            ?: error("Could not read the selected file.")
                    }
                    if (bytes.size > 512 * 1024) error("Source files must be 512 KB or smaller.")
                    repository.createFile(fileDirectory, name, bytes.toString(Charsets.UTF_8))
                    serverFiles = repository.allFiles()
                    Toast.makeText(context, "File uploaded.", Toast.LENGTH_SHORT).show()
                } catch (error: Exception) {
                    Toast.makeText(context, error.message ?: "Upload failed.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    val updatePackageLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null && !previewMode) {
            connectionScope.launch {
                activePackageId = "uploading"
                packageProgress = 0f
                packageProgressLabel = "Reading ZIP package"
                packageError = ""
                try {
                    val filename = queryDisplayName(context, uri)
                    require(filename.endsWith(".zip", ignoreCase = true)) { "Choose a file ending in .zip." }
                    val bytes = withContext(Dispatchers.IO) {
                        val input = context.contentResolver.openInputStream(uri)
                            ?: error("Could not read the selected ZIP file.")
                        input.use { stream ->
                            val output = ByteArrayOutputStream()
                            val buffer = ByteArray(64 * 1024)
                            var total = 0
                            while (true) {
                                val count = stream.read(buffer)
                                if (count < 0) break
                                total += count
                                require(total <= 50 * 1024 * 1024) { "The ZIP package exceeds the 50 MB limit." }
                                output.write(buffer, 0, count)
                            }
                            output.toByteArray()
                        }
                    }
                    val result = repository.uploadUpdatePackage(filename, bytes) { label, progress ->
                        packageProgressLabel = label
                        packageProgress = progress
                    }
                    updatePackages = repository.updatePackages()
                    packageLibraryLoaded = true
                    updateStatus = repository.updateStatus()
                    val manifest = result.optJSONObject("manifest") ?: JSONObject()
                    packageProgressLabel = "Validated ${filename} · version ${manifest.optString("bot_version")}"
                    Toast.makeText(context, "Aharane update ZIP validated and saved.", Toast.LENGTH_LONG).show()
                } catch (error: Exception) {
                    packageError = error.message ?: "ZIP upload or validation failed."
                    packageProgressLabel = "Package upload or validation failed"
                    Toast.makeText(context, packageError, Toast.LENGTH_LONG).show()
                } finally {
                    activePackageId = null
                }
            }
        }
    }

    val chatAttachmentLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        val conversation = activeConversation
        if (uri != null && conversation != null) {
            connectionScope.launch {
                try {
                    val name = queryDisplayName(context, uri)
                    val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
                    val bytes = withContext(Dispatchers.IO) {
                        val input = context.contentResolver.openInputStream(uri)
                            ?: error("Could not read the selected attachment.")
                        input.use { stream ->
                            val output = ByteArrayOutputStream()
                            val buffer = ByteArray(64 * 1024)
                            var total = 0
                            while (true) {
                                val count = stream.read(buffer)
                                if (count < 0) break
                                total += count
                                require(total <= 24 * 1024 * 1024) {
                                    "WhatsApp attachments are limited to 24 MB in Aharane."
                                }
                                output.write(buffer, 0, count)
                            }
                            output.toByteArray()
                        }
                    }
                    enqueueOutgoingMedia(conversation, bytes, mime, name, "")
                } catch (error: Exception) {
                    Toast.makeText(context, error.message ?: "Attachment could not be sent.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    // Stickers are stored in this app's private files directory on this device.
    val stickerLibrary = remember(context) { StickerLibrary(context.applicationContext) }
    var stickerEntries by remember { mutableStateOf(emptyList<StickerEntry>()) }
    LaunchedEffect(stickerLibrary) { stickerEntries = stickerLibrary.list() }

    val chatStickerLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        val conversation = activeConversation
        if (uri != null && conversation != null) {
            connectionScope.launch {
                try {
                    require(!previewMode) {
                        "Preview mode cannot edit the local sticker tray."
                    }
                    val bytes = withContext(Dispatchers.IO) {
                        val input = context.contentResolver.openInputStream(uri)
                            ?: error("Could not read the selected sticker.")
                        input.use { stream ->
                            val output = ByteArrayOutputStream()
                            val buffer = ByteArray(16 * 1024)
                            var total = 0
                            while (true) {
                                val count = stream.read(buffer)
                                if (count < 0) break
                                total += count
                                require(total <= MAX_WEBP_STICKER_BYTES) {
                                    "WebP stickers must be 500 KB or smaller."
                                }
                                output.write(buffer, 0, count)
                            }
                            output.toByteArray()
                        }
                    }
                    val invalidReason = validateWebpStickerPayload(bytes)
                    require(invalidReason == null) {
                        invalidReason ?: "Choose a valid WebP sticker."
                    }
                    stickerLibrary.add(bytes)
                    stickerEntries = stickerLibrary.list()
                    Toast.makeText(context, "Sticker added to your tray.", Toast.LENGTH_SHORT).show()
                } catch (error: Exception) {
                    Toast.makeText(context, error.message ?: "Sticker could not be added.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    suspend fun reloadServerData() {
        // The authenticated status response is the connectivity signal. A
        // secondary module (storage, activity, files, or packages) may fail
        // independently without falsely marking a reachable server Offline.
        runtime = repository.runtimeSnapshot()
        serverReachable = true
        serverError = ""
        val failures = mutableListOf<String>()

        runCatching { repository.ownerSettings() }
            .onSuccess { owners = it }
            .onFailure { failures += "Owner settings: ${it.message ?: "unavailable"}" }
        runCatching { repository.environment() }
            .onSuccess { environmentRows = it }
            .onFailure { failures += "ENV: ${it.message ?: "unavailable"}" }
        runCatching { repository.aiReplyAvailability() }
            .onSuccess { aiReplyAvailable = it.enabled }
            .onFailure { aiReplyAvailable = false }
        runCatching { repository.activity(30) }
            .onSuccess { activityRows = it }
            .onFailure { failures += "Activity: ${it.message ?: "unavailable"}" }
        runCatching { repository.storage() }
            .onSuccess { storageSnapshot = it }
            .onFailure { failures += "Storage: ${it.message ?: "unavailable"}" }
        runCatching { repository.metrics() }
            .onSuccess { messageMetrics = it }
            .onFailure { messageMetrics = null }
        runCatching { repository.fileTree() }
            .onSuccess { fileDraft = it }
            .onFailure { failures += "Files draft: ${it.message ?: "unavailable"}" }
        runCatching { repository.allFiles() }
            .onSuccess {
                serverFiles = it
                workspaceRevision += 1
            }
            .onFailure { failures += "Files: ${it.message ?: "unavailable"}" }
        runCatching { repository.chats(ChatAccount.PRIVATE) }
            .onSuccess {
                runCatching {
                    chatsByAccount[ChatAccount.PRIVATE] = localChatRepository?.saveConversations(it) ?: it
                }.onFailure { error ->
                    chatsByAccount[ChatAccount.PRIVATE] = it
                    localChatStorageError = error.message ?: "Private chats could not be stored locally."
                }
            }
            .onFailure { failures += "Private inbox: ${it.message ?: "unavailable"}" }
        runCatching { repository.chats(ChatAccount.PUBLIC) }
            .onSuccess {
                runCatching {
                    chatsByAccount[ChatAccount.PUBLIC] = localChatRepository?.saveConversations(it) ?: it
                }.onFailure { error ->
                    chatsByAccount[ChatAccount.PUBLIC] = it
                    localChatStorageError = error.message ?: "Public chats could not be stored locally."
                }
            }
            .onFailure { failures += "Public inbox: ${it.message ?: "unavailable"}" }
        runCatching { repository.updatePackages() }
            .onSuccess {
                updatePackages = it
                packageLibraryLoaded = true
            }
            .onFailure { failures += "Update packages: ${it.message ?: "unavailable"}" }
        runCatching { repository.updateStatus() }
            .onSuccess { updateStatus = it }
            .onFailure { failures += "Update status: ${it.message ?: "unavailable"}" }

        if (failures.isNotEmpty()) serverError = failures.joinToString(" · ")
    }

    // Cache source files after the inbox has started loading; large workspaces
    // must never delay the first usable chat screen.
    LaunchedEffect(authenticated, serverReachable, previewMode) {
        if (!authenticated || previewMode || !serverReachable) return@LaunchedEffect
        runCatching {
            withContext(Dispatchers.IO) { WorkspaceSyncService.sync(repository, workspaceStore) }
        }.onSuccess {
            serverFiles = it
            workspaceRevision += 1
        }.onFailure {
            serverError = it.message ?: "Offline workspace cache could not be refreshed."
        }
    }

    LaunchedEffect(authenticated, previewMode) {
        if (authenticated && !previewMode) {
            AharaneNotificationScheduler.schedule(context)
            if (android.os.Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
            busy = true
            serverError = ""
            try {
                reloadServerData()
            } catch (error: Exception) {
                serverReachable = false
                runtime = null
                serverError = error.message ?: "Could not load Aharane data."
            } finally {
                busy = false
            }
        }
    }

    // Local observation has no network dependency and is cancelled on a selection change.
    LaunchedEffect(activeConversation?.key, previewMode, localChatRepository) {
        conversationSearchRequestId += 1
        conversationSearchResults = null
        val conversation = activeConversation ?: return@LaunchedEffect
        if (previewMode) return@LaunchedEffect
        val local = localChatRepository ?: return@LaunchedEffect
        try {
            local.observeMessages(conversation.key).collect { rows ->
                messagesByConversation[conversation.key] = rows.filter { it.key == conversation.key }
                localHistoryLoaded[conversation.key] = true
                localHistoryErrors.remove(conversation.key)
                olderPagesByConversation[conversation.key] = local.hasOlderMessages(conversation.key)
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
        catch (failure: Exception) {
            localHistoryErrors[conversation.key] = failure.message ?: "Could not load encrypted local messages."
        }
    }

    LaunchedEffect(activeConversation?.key, authenticated, previewMode, serverReachable, localChatRepository) {
        val conversation = activeConversation ?: return@LaunchedEffect
        if (previewMode || !authenticated || !serverReachable) return@LaunchedEffect
        syncInProgress[conversation.key] = true
        try {
            publishMessages(conversation.key, refreshConversationIncrementally(conversation))
            olderPagesByConversation[conversation.key] = localChatRepository?.hasOlderMessages(conversation.key) ?: false
            syncErrors.remove(conversation.key)
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
        catch (failure: Exception) {
            syncErrors[conversation.key] = failure.message ?: "Could not sync this conversation."
        } finally {
            syncInProgress[conversation.key] = false
        }
    }

    // A modest foreground refresh synchronises only message deltas, not full history.
    // This path does not call WhatsApp presence or read-receipt APIs.
    LaunchedEffect(authenticated, previewMode, accountName, activeConversation?.key, localChatRepository) {
        if (!authenticated || previewMode) return@LaunchedEffect
        while (true) {
            delay(5 * 60_000L)
            try {
                runtime = repository.runtimeSnapshot()
                serverReachable = true
            } catch (error: Exception) {
                serverReachable = false
                runtime = null
                serverError = error.message ?: "Aharane server is unreachable."
                continue
            }

            val openConversation = activeConversation
            val account = openConversation?.key?.account ?: ChatAccount.valueOf(accountName)
            val failures = mutableListOf<String>()
            runCatching {
                val rows = repository.chats(account)
                chatsByAccount[account] = localChatRepository?.saveConversations(rows) ?: rows
            }.onFailure { failures += "Inbox: ${it.message ?: "unavailable"}" }
            if (openConversation != null) {
                runCatching {
                    publishMessages(openConversation.key, refreshConversationIncrementally(openConversation))
                    olderPagesByConversation[openConversation.key] = localChatRepository?.hasOlderMessages(openConversation.key) ?: false
                }.onFailure { failures += "Conversation sync: ${it.message ?: "unavailable"}" }
            }
            runCatching { repository.updateStatus() }
                .onSuccess { updateStatus = it }
                .onFailure { failures += "Update status: ${it.message ?: "unavailable"}" }
            if (failures.isNotEmpty()) serverError = failures.joinToString(" · ")
        }
    }

    LaunchedEffect(notificationAccount, notificationJid, notificationRequestId, authenticated) {
        if (!authenticated || previewMode || notificationAccount.isNullOrBlank() || notificationJid.isNullOrBlank() || notificationRequestId == 0L) {
            return@LaunchedEffect
        }
        val target = ChatAccount.fromApiValue(notificationAccount) ?: run {
            onNotificationHandled()
            return@LaunchedEffect
        }
        try {
            accountName = target.name
            destinationName = MainDestination.CHATS.name
            val conversations = repository.chats(target)
            chatsByAccount[target] = conversations
            activeConversation = conversations.firstOrNull { it.key.jid == notificationJid }
            if (activeConversation == null) {
                Toast.makeText(context, "That conversation is no longer available.", Toast.LENGTH_SHORT).show()
            }
        } catch (error: Exception) {
            Toast.makeText(context, error.message ?: "Could not open this conversation.", Toast.LENGTH_LONG).show()
        } finally {
            onNotificationHandled()
        }
    }

    fun openPreviewDocument(path: String) {
        val existing = editorDocuments.firstOrNull { it.path == path }
        if (existing == null) {
            val source = DesignPreviewFixtures.sourceFiles[path] ?: return
            editorDocuments.add(StudioEditorDocument(path = path, content = source))
        }
        activeEditorPath = path
        editorOpen = true
        activeConversation = null
    }

    fun openSourceDocument(path: String) {
        if (previewMode) {
            openPreviewDocument(path)
            return
        }
        connectionScope.launch {
            val cachedRecord = workspaceStore.file(path)
            val cachedText = workspaceStore.readText(path)
            try {
                val source = if (serverReachable) repository.previewFile(path) else null
                if (source != null) {
                    runCatching {
                        workspaceStore.cacheRemoteText(source.path, source.content, source.sha256, source.language)
                        workspaceRevision += 1
                    }
                    val document = StudioEditorDocument(
                        path = source.path, content = source.content,
                        languageLabel = source.language.replaceFirstChar { it.uppercase(Locale.ROOT) },
                        sha256 = source.sha256
                    )
                    val index = editorDocuments.indexOfFirst { it.path == path }
                    if (index >= 0) editorDocuments[index] = document else editorDocuments.add(document)
                } else if (cachedText != null && cachedRecord != null) {
                    val document = StudioEditorDocument(
                        path = path, content = cachedText,
                        languageLabel = cachedRecord.language.ifBlank { "Text" }.replaceFirstChar { it.uppercase(Locale.ROOT) },
                        sha256 = cachedRecord.serverSha256
                    )
                    val index = editorDocuments.indexOfFirst { it.path == path }
                    if (index >= 0) editorDocuments[index] = document else editorDocuments.add(document)
                } else {
                    error("This file has not been saved for offline use yet. Connect once to cache it.")
                }
                activeEditorPath = path
                editorOpen = true
                activeConversation = null
            } catch (error: Exception) {
                if (cachedText != null && cachedRecord != null) {
                    val document = StudioEditorDocument(
                        path = path, content = cachedText,
                        languageLabel = cachedRecord.language.ifBlank { "Text" }.replaceFirstChar { it.uppercase(Locale.ROOT) },
                        sha256 = cachedRecord.serverSha256
                    )
                    val index = editorDocuments.indexOfFirst { it.path == path }
                    if (index >= 0) editorDocuments[index] = document else editorDocuments.add(document)
                    activeEditorPath = path
                    editorOpen = true
                    activeConversation = null
                } else {
                    Toast.makeText(context, error.message ?: "Could not open source file.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    fun refreshFiles() {
        if (previewMode) return
        connectionScope.launch {
            runCatching {
                fileDraft = repository.fileTree()
                repository.allFiles()
            }
                .onSuccess { serverFiles = it }
                .onFailure { Toast.makeText(context, it.message ?: "Could not refresh files.", Toast.LENGTH_LONG).show() }
        }
    }

    fun openExternalAttachment(bytes: ByteArray, fileName: String, mimeType: String) {
        runCatching {
            val directory = File(context.cacheDir, "shared-media").apply { mkdirs() }
            sharedMediaFile?.delete()
            val safeName = fileName.substringAfterLast('/').replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "attachment" }
            val file = File(directory, safeName)
            file.writeBytes(bytes)
            val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
            val view = Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, mimeType.ifBlank { "application/octet-stream" })
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            view.clipData = ClipData.newUri(context.contentResolver, safeName, uri)
            context.startActivity(Intent.createChooser(view, "Open attachment"))
            sharedMediaFile = file
        }.onFailure {
            Toast.makeText(context, it.message ?: "No app could open this attachment.", Toast.LENGTH_LONG).show()
        }
    }

    DisposableEffect(Unit) {
        onDispose { sharedMediaFile?.delete() }
    }

    fun exportSource() {
        if (previewMode) return
        connectionScope.launch {
            try {
                pendingExportBytes = repository.exportSourceZip()
                zipExportLauncher.launch("aharane-source.zip")
            } catch (error: Exception) {
                Toast.makeText(context, error.message ?: "Source export failed.", Toast.LENGTH_LONG).show()
            }
        }
    }

    fun exportSelection(paths: List<String>) {
        if (previewMode || paths.isEmpty()) return
        connectionScope.launch {
            try {
                pendingExportBytes = repository.exportFiles(paths)
                zipExportLauncher.launch("aharane-selection.zip")
            } catch (error: Exception) {
                Toast.makeText(context, error.message ?: "ZIP export failed.", Toast.LENGTH_LONG).show()
            }
        }
    }

    fun runFileDialogAction() {
        if (previewMode) {
            fileDialogMode = ""
            selectedFile = null
            pendingDeletePaths = emptyList()
            pendingMovePaths = emptyList()
            Toast.makeText(context, "Preview mode does not modify server files.", Toast.LENGTH_SHORT).show()
            return
        }
        if (!authenticated || !serverReachable) {
            Toast.makeText(context, "Connect to the Aharane server before modifying files.", Toast.LENGTH_SHORT).show()
            return
        }
        val mode = fileDialogMode
        val name = fileDialogName.trim()
        val entry = selectedFile
        connectionScope.launch {
            busy = true
            fileDialogError = ""
            try {
                when (mode) {
                    "create-file" -> repository.createFile(fileDirectory, name, "")
                    "create-folder" -> repository.createFolder(fileDirectory, name)
                    "rename" -> repository.renameFile(entry?.path ?: error("Select a file first."), name)
                    "duplicate" -> repository.duplicateSourceEntry(
                        entry ?: error("Select a file first."),
                        name
                    )
                    "move" -> if (pendingMovePaths.isNotEmpty()) {
                        repository.moveFiles(pendingMovePaths, name)
                    } else {
                        repository.moveFile(entry?.path ?: error("Select a file first."), name)
                    }
                    "delete" -> repository.deleteFiles(pendingDeletePaths)
                }
                fileDialogMode = ""
                selectedFile = null
                pendingDeletePaths = emptyList()
                pendingMovePaths = emptyList()
                serverFiles = repository.allFiles()
                Toast.makeText(context, "File changes saved.", Toast.LENGTH_SHORT).show()
            } catch (error: Exception) {
                fileDialogError = error.message ?: "File operation failed."
                Toast.makeText(context, fileDialogError, Toast.LENGTH_LONG).show()
            } finally {
                busy = false
            }
        }
    }

    fun removeUpdatePackage(pkg: AharaneUpdatePackage) {
        if (previewMode) {
            updatePackages = updatePackages.filterNot { it.updateId == pkg.updateId }
            packageProgressLabel = "Preview sample package removed locally. No server change was made."
            return
        }
        if (!authenticated || !serverReachable) {
            packageError = "Connect to the Aharane server before removing a package."
            return
        }
        connectionScope.launch {
            activePackageId = pkg.updateId
            packageError = ""
            packageProgressLabel = "Removing ${pkg.filename}"
            try {
                repository.removeUpdatePackage(pkg.updateId)
                updatePackages = repository.updatePackages()
                packageLibraryLoaded = true
                updateStatus = repository.updateStatus()
                packageProgressLabel = "Package removed. The running bot was not changed."
            } catch (error: Exception) {
                packageError = error.message ?: "Could not remove the update package."
            } finally {
                activePackageId = null
            }
        }
    }

    fun deployUpdatePackage(pkg: AharaneUpdatePackage) {
        if (previewMode) {
            packageProgressLabel = "Preview only · deployment was not sent to a server."
            Toast.makeText(context, "Preview mode cannot deploy updates.", Toast.LENGTH_SHORT).show()
            return
        }
        if (!authenticated || !serverReachable) {
            packageError = "Connect to the Aharane server before deploying an update."
            return
        }
        connectionScope.launch {
            activePackageId = pkg.updateId
            packageProgress = 0f
            packageProgressLabel = "Submitting deployment request"
            packageError = ""
            try {
                val accepted = repository.deployUpdatePackage(pkg.updateId)
                packageProgressLabel = accepted.optString(
                    "message",
                    "The server accepted the update and is preparing a separate release."
                )
                var terminalStatus = false
                for (attempt in 0 until 45) {
                    delay(2_000)
                    try {
                        updateStatus = repository.updateStatus()
                        val state = updateStatus.optJSONObject("update") ?: JSONObject()
                        val status = state.optString("status", "idle")
                        when (status) {
                            "failed" -> {
                                packageError = state.optString("message").ifBlank { "The server reported that deployment failed." }
                                packageProgressLabel = "Deployment failed"
                                terminalStatus = true
                            }
                            "rolled_back" -> {
                                packageError = state.optString("message").ifBlank { "The new release failed its health check and the previous release was restored." }
                                packageProgressLabel = "Deployment rolled back · previous release restored."
                                terminalStatus = true
                            }
                            "rollback_failed" -> {
                                packageError = state.optString("message").ifBlank { "Automatic rollback failed. Manual recovery is required." }
                                packageProgressLabel = "CRITICAL · automatic rollback failed."
                                terminalStatus = true
                            }
                            "succeeded" -> {
                                packageProgressLabel = "Deployment passed the systemd startup health check."
                                terminalStatus = true
                            }
                            "awaiting-healthcheck" -> packageProgressLabel = "Release activated · waiting for systemd startup health-check confirmation."
                            "preparing" -> packageProgressLabel = "Preparing the new release · the running bot has not yet switched."
                        }
                    } catch (error: Exception) {
                        serverReachable = false
                        runtime = null
                        packageProgressLabel = "Aharane is restarting or temporarily unreachable. Waiting for its health-check status…"
                    }
                    if (terminalStatus) break
                }
                updatePackages = runCatching { repository.updatePackages() }.getOrDefault(updatePackages)
                if (!terminalStatus && packageError.isBlank()) {
                    val state = updateStatus.optJSONObject("update") ?: JSONObject()
                    packageProgressLabel = when (state.optString("status")) {
                        "awaiting-healthcheck" -> "The new release is active, but final health-check confirmation has not been received yet. Check Home and refresh status."
                        "failed" -> "Deployment failed: ${state.optString("message")}"
                        else -> "The deployment request was accepted. The server has not yet returned a final result."
                    }
                }
            } catch (error: Exception) {
                packageError = error.message ?: "Could not deploy the update package."
                packageProgressLabel = "Deployment request failed"
            } finally {
                activePackageId = null
            }
        }
    }

    fun onFileEntryAction(entry: StudioFileEntry, action: String) {
        if (previewMode) {
            if (action == "open" && !entry.isDirectory) openPreviewDocument(entry.path)
            else if (action == "update_bot") {
                Toast.makeText(context, "Preview ZIP files are examples only. Importing or deploying packages is disabled in Preview mode.", Toast.LENGTH_LONG).show()
            }
            return
        }
        if (!authenticated || !serverReachable) {
            Toast.makeText(context, "Connect to the Aharane server before managing files.", Toast.LENGTH_SHORT).show()
            return
        }
        val serverEntry = serverFiles.firstOrNull { it.path == entry.path }
            ?: ServerFileEntry(entry.name, entry.path, entry.isDirectory, null, null, false)
        when (action) {
            "open" -> if (!entry.isDirectory) openSourceDocument(entry.path)
            "update_bot" -> {
                if (!entry.name.endsWith(".zip", ignoreCase = true)) {
                    Toast.makeText(context, "Choose a ZIP update package.", Toast.LENGTH_SHORT).show()
                } else {
                    connectionScope.launch {
                        activePackageId = "workspace-import"
                        packageProgress = 0f
                        packageError = ""
                        packageProgressLabel = "Reading workspace ZIP"
                        try {
                            val bytes = repository.downloadSourceFile(entry.path)
                            val result = repository.uploadUpdatePackage(entry.name, bytes) { label, progress ->
                                packageProgressLabel = label
                                packageProgress = progress
                            }
                            updatePackages = repository.updatePackages()
                            packageLibraryLoaded = true
                            updateStatus = repository.updateStatus()
                            val manifest = result.optJSONObject("manifest") ?: JSONObject()
                            packageProgressLabel = "Validated ${entry.name} · version ${manifest.optString("bot_version")}"
                            Toast.makeText(context, "Workspace ZIP validated and added to Update packages.", Toast.LENGTH_LONG).show()
                        } catch (error: Exception) {
                            packageError = error.message ?: "Workspace ZIP validation failed."
                            packageProgressLabel = "ZIP import or validation failed"
                            Toast.makeText(context, packageError, Toast.LENGTH_LONG).show()
                        } finally {
                            activePackageId = null
                        }
                    }
                }
            }
            "rename", "duplicate", "move" -> {
                selectedFile = serverEntry
                fileDialogMode = action
                fileDialogName = if (action == "move") "" else entry.name
                fileDialogError = ""
            }
            "delete" -> {
                selectedFile = serverEntry
                pendingDeletePaths = listOf(entry.path)
                pendingMovePaths = emptyList()
                fileDialogMode = "delete"
                fileDialogError = ""
            }
            "download-zip" -> exportSelection(listOf(entry.path))
            else -> Toast.makeText(context, "This file action is not available.", Toast.LENGTH_SHORT).show()
        }
    }

    val currentDestination = MainDestination.valueOf(destinationName)
    val tabPagerState = rememberPagerState(initialPage = MainDestination.entries.indexOf(currentDestination)) {
        MainDestination.entries.size
    }
    LaunchedEffect(currentDestination) {
        val index = MainDestination.entries.indexOf(currentDestination)
        if (index >= 0 && tabPagerState.settledPage != index) {
            tabPagerState.animateScrollToPage(
                page = index,
                animationSpec = StudioFoundationContract.Motion.stateChangeSpec<Float>(
                    enabled = motionEnabled,
                    targetMillis = StudioFoundationContract.Motion.ScreenTransitionMillis
                )
            )
        }
    }
    LaunchedEffect(tabPagerState, activeConversation) {
        snapshotFlow { tabPagerState.settledPage }.collect { page ->
            if (activeConversation == null && page in MainDestination.entries.indices) {
                val name = MainDestination.entries[page].name
                if (destinationName != name) destinationName = name
            }
        }
    }
    val selectedAccount = ChatAccount.valueOf(accountName)
    val selectedFilter = ChatFilter.valueOf(filterName)
    val connected = authenticated && !previewMode && serverReachable

    fun openPairingScreen(target: ChatAccount) {
        pairingAccount = target
        pairingCode = ""
        pairingMethod = "pin"
        pairingQrValue = ""
        pairingQrRequested = false
        pairingLoading = false
        pairingError = ""
        pairingAttemptStarted = false
    }

    LaunchedEffect(pairingAccount, connected, previewMode, pairingAttemptStarted) {
        val target = pairingAccount ?: return@LaunchedEffect
        if (!connected || previewMode || !pairingAttemptStarted) return@LaunchedEffect
        while (pairingAccount == target && pairingAttemptStarted) {
            delay(1800)
            val latest = runCatching { repository.runtimeSnapshot() }.getOrNull() ?: continue
            runtime = latest
            val state = if (target == ChatAccount.PRIVATE) latest.privateAccount else latest.publicAccount
            when {
                state.pairingSucceeded -> {
                    pairingQrRequested = false
                    pairingAttemptStarted = false
                    pairingCode = ""
                    pairingQrValue = ""
                    pairingError = "The replacement WhatsApp session is connected. Your previous session was kept until this new link was confirmed."
                    return@LaunchedEffect
                }
                state.pairingError.isNotBlank() -> {
                    pairingCode = ""
                    pairingQrValue = ""
                    pairingQrRequested = false
                    pairingAttemptStarted = false
                    pairingError = state.pairingError
                    return@LaunchedEffect
                }
            }
        }
    }

    LaunchedEffect(pairingAccount, pairingMethod, pairingQrRequested, connected) {
        val target = pairingAccount ?: return@LaunchedEffect
        if (!connected || previewMode || pairingMethod != "qr" || !pairingQrRequested) return@LaunchedEffect
        while (pairingAccount == target && pairingMethod == "qr" && pairingQrRequested) {
            try {
                val response = repository.pairingQr(target)
                val qr = response.optString("qr")
                if (qr.isNotBlank()) pairingQrValue = qr
                val latest = runCatching { repository.runtimeSnapshot() }.getOrNull()
                if (latest != null) {
                    runtime = latest
                    val accountState = if (target == ChatAccount.PRIVATE) latest.privateAccount else latest.publicAccount
                    if (accountState.pairingSucceeded) {
                        pairingQrRequested = false
                        pairingAttemptStarted = false
                        pairingQrValue = ""
                        pairingError = "The replacement WhatsApp session is connected. Your previous session was kept until this new link was confirmed."
                        return@LaunchedEffect
                    }
                    if (accountState.pairingError.isNotBlank()) {
                        pairingQrRequested = false
                        pairingAttemptStarted = false
                        pairingQrValue = ""
                        pairingError = accountState.pairingError
                        return@LaunchedEffect
                    }
                }
            } catch (error: Exception) {
                pairingError = error.message ?: "The QR code could not be loaded. Try requesting a fresh one."
                pairingQrRequested = false
                pairingAttemptStarted = false
                return@LaunchedEffect
            }
            delay(1800)
        }
        if (pairingAccount == target && pairingMethod == "qr" && pairingQrRequested && pairingQrValue.isBlank()) {
            pairingError = "WhatsApp did not provide a QR code in time. Request a fresh code when the connection is ready."
            pairingQrRequested = false
            pairingAttemptStarted = false
        }
    }

    suspend fun beginAccountLink(target: ChatAccount) {
        runtime = repository.runtimeSnapshot()
        openPairingScreen(target)
    }

    fun cancelPendingPairing(target: ChatAccount) {
        if (pairingAttemptStarted && connected && !previewMode) {
            connectionScope.launch {
                runCatching { repository.cancelPairing(target) }
            }
        }
    }

    suspend fun obtainCachedOrRemoteMedia(
        conversation: ChatSummary,
        message: ChatMessage,
        requireSavedCopy: Boolean = false
    ): ByteArray {
        require(!message.isViewOnce) { "View-once media cannot be cached or reopened from local storage." }
        val local = localChatRepository
        val cached = local?.cachedMediaInfo(conversation.key, message.messageId)
        if (!cached?.cachedMediaPath.isNullOrBlank() && !cached?.cachedMediaSha256.isNullOrBlank()) {
            val stored = runCatching {
                withContext(Dispatchers.IO) {
                    encryptedMediaCache.read(
                        conversation.key.account.apiValue,
                        conversation.key.jid,
                        message.messageId,
                        cached!!.cachedMediaPath!!,
                        cached.cachedMediaSha256!!
                    )
                }
            }.getOrNull()
            if (stored != null) {
                return stored
            }
        }
        if (!connected) error("This attachment is not available on this device right now.")
        val bytes = try {
            repository.mediaBytes(conversation, message)
        } catch (failure: Exception) {
            val detail = failure.message.orEmpty()
            if (Regex("(?i)(connect|pair|link).{0,50}(whatsapp|account)|(whatsapp|account).{0,50}(connect|pair|link)").containsMatchIn(detail)) {
                throw IllegalStateException("This attachment is not available on this device right now.")
            }
            throw failure
        }
        val cacheWrite = runCatching {
            val localRepository = local ?: error("Local media storage is unavailable.")
            val record = withContext(Dispatchers.IO) {
                encryptedMediaCache.store(
                    conversation.key.account.apiValue,
                    conversation.key.jid,
                    message.messageId,
                    bytes,
                    viewOnce = message.isViewOnce
                )
            }
            localRepository.recordMediaCache(conversation.key, message.messageId, record.relativePath, record.sha256, record.sizeBytes)
        }
        if (requireSavedCopy && cacheWrite.isFailure) {
            error("Media could not be saved on this phone.")
        }
        return bytes
    }

    LaunchedEffect(selectedAccount, connected, previewMode, chatAppearanceRevision) {
        chatAppearance = chatAppearanceStore.resolve(selectedAccount).toJson()
        if (connected) {
            try {
                val visibility = repository.visibility(selectedAccount)
                showIndividualChats = visibility.optJSONObject("individuals")?.optString("mode") != "selected"
                showGroupChats = visibility.optJSONObject("groups")?.optString("mode") != "selected"
                starredPreviews = repository.starredPreviews(selectedAccount)
            } catch (error: Exception) {
                serverError = error.message ?: "Could not load chat preferences."
            }
        } else if (previewMode) {
            showIndividualChats = true
            showGroupChats = true
        }
    }
    val currentAccountState = when (selectedAccount) {
        ChatAccount.PRIVATE -> runtime?.privateAccount
        ChatAccount.PUBLIC -> runtime?.publicAccount
    }

    LaunchedEffect(connected, selectedAccount, currentAccountState?.connected, localChatRepository, chatsByAccount[selectedAccount], mediaOutboxRevision, outboxRetryTick) {
        if (!connected || currentAccountState?.connected != true) return@LaunchedEffect
        val local = localChatRepository ?: return@LaunchedEffect
        val conversations = chatsByAccount[selectedAccount].orEmpty()
        if (conversations.isEmpty()) return@LaunchedEffect
        val pending = local.pendingOutgoingMessages(selectedAccount)
        pending.forEach { row ->
            val conversation = conversations.firstOrNull { it.key.jid == row.jid } ?: return@forEach
            flushQueuedTextMessage(conversation, row.clientMessageId)
        }
        val pendingMedia = local.pendingOutgoingMedia(selectedAccount)
        pendingMedia.forEach { row ->
            val conversation = conversations.firstOrNull { it.key.jid == row.jid } ?: return@forEach
            flushQueuedMediaMessage(conversation, row.clientMessageId)
        }
    }
    val currentChats = if (previewMode) DesignPreviewFixtures.conversations else chatsByAccount[selectedAccount].orEmpty()
    val cachedWorkspaceEntries = remember(workspaceRevision) { workspaceStore.entries() }
    val sourceFileEntries = if (previewMode) {
        DesignPreviewFixtures.files.map { StudioFileEntry(it.name, it.path, it.isDirectory, it.sizeLabel) }
    } else {
        val liveEntries = serverFiles.map { entry ->
            StudioFileEntry(
                name = entry.name,
                path = entry.path,
                isDirectory = entry.isDirectory,
                sizeLabel = entry.sizeBytes?.let(::formatBytes),
                modifiedLabel = entry.modifiedAt
            )
        }
        val cachedEntries = cachedWorkspaceEntries.map { entry ->
            StudioFileEntry(
                name = entry.name,
                path = entry.path,
                isDirectory = entry.isDirectory,
                sizeLabel = entry.sizeBytes?.let(::formatBytes),
                modifiedLabel = entry.modifiedAt
            )
        }
        (liveEntries + cachedEntries).distinctBy { it.path }
    }
    val studioFileEntries = sourceFileEntries + listOf(
        StudioFileEntry("Update packages", "Update packages", true)
    ) + updatePackages.map { pkg ->
        StudioFileEntry(
            name = pkg.filename,
            path = "Update packages/${pkg.updateId}.zip",
            isDirectory = false,
            sizeLabel = "${pkg.sizeLabel} · v${pkg.version}",
            modifiedLabel = pkg.validatedAt ?: pkg.createdAt
        )
    }
    val environmentValues = if (previewMode) previewEnvironmentValues else environmentRows.map {
        EnvironmentValue(it.key, it.value, it.readOnly, it.type, it.secret)
    }

    Box(
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background),
        contentAlignment = Alignment.TopCenter
    ) {
    Column(
        Modifier
            .then(
                if (editorOpen || activeConversation != null || commandBuilderOpen || engineLibraryOpen) Modifier
                else Modifier.widthIn(max = StudioFoundationContract.Layout.ContentMaxWidth)
            )
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.statusBars)
    ) {
        if (!editorOpen && activeConversation == null && !commandBuilderOpen && !engineLibraryOpen) {
            StudioHeader(
                connected = connected,
                preview = previewMode,
                showBrand = currentDestination == MainDestination.HOME,
                showStatus = false
            )
        }

        if (previewMode) {
            Row(
                Modifier.fillMaxWidth().background(StudioPalette.Soft)
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                Text("PREVIEW", color = StudioPalette.Accent, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                Text("Sample data only · actions never reach your server", color = StudioPalette.Ink, fontSize = 11.5.sp)
            }
        }

        if (serverError.isNotBlank() && (connected || (authenticated && !previewMode))) {
            Text(
                if (connected) userFacingServerError(serverError)
                else "Offline · showing content saved on this phone. It will sync when the server is reachable.",
                color = StudioPalette.Bad,
                fontSize = 11.5.sp,
                modifier = Modifier.fillMaxWidth().background(StudioPalette.Surface).padding(horizontal = 14.dp, vertical = 5.dp)
            )
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                engineLibraryOpen && !commandBuilderOpen -> EngineLibraryScreen(
                    repository = repository,
                    connected = connected,
                    onBack = { engineLibraryOpen = false }
                )
                commandBuilderOpen -> {
                    // Keep the builder composed while the Engine library is open;
                    // unsaved graphs and socket positions must survive code editing.
                    VisualCommandBuilderScreen(
                        repository = repository,
                        connected = connected,
                        previewMode = previewMode,
                        onBack = { commandBuilderOpen = false; engineLibraryOpen = false },
                        onManageEngines = { engineLibraryOpen = true }
                    )
                    if (engineLibraryOpen) {
                        Dialog(
                            onDismissRequest = { engineLibraryOpen = false },
                            properties = DialogProperties(usePlatformDefaultWidth = false)
                        ) {
                            Box(Modifier.fillMaxSize()) {
                                EngineLibraryScreen(
                                    repository = repository,
                                    connected = connected,
                                    onBack = { engineLibraryOpen = false }
                                )
                            }
                        }
                    }
                }
                editorOpen -> CodeEditorScreen(
                    modifier = Modifier.fillMaxSize(),
                    onClose = {
                        editorOpen = false
                        activeEditorPath = null
                        if (editorFromConfiguration) configurationOpen = true
                    },
                    openDocuments = editorDocuments.toList(),
                    activeDocumentPath = activeEditorPath,
                    availableFiles = if (previewMode) DesignPreviewFixtures.sourceFiles.keys.toList() else (serverFiles.filterNot { it.isDirectory }.map { it.path } + cachedWorkspaceEntries.filterNot { it.isDirectory }.map { it.path }).distinct(),
                    editable = true,
                    lineNumbers = editorLineNumbers,
                    fontSizeSp = editorFontSize,
                    editorTheme = editorTheme,
                    onOpenFile = ::openSourceDocument,
                    onSelectDocument = { activeEditorPath = it },
                    onCloseDocument = { path ->
                        editorDocuments.removeAll { it.path == path }
                        if (activeEditorPath == path) activeEditorPath = editorDocuments.lastOrNull()?.path
                    },
                    onContentChange = { path, content ->
                        val index = editorDocuments.indexOfFirst { it.path == path }
                        if (index >= 0) editorDocuments[index] = editorDocuments[index].copy(content = content)
                    },
                    onSave = { path, content ->
                        if (previewMode) {
                            val index = editorDocuments.indexOfFirst { it.path == path }
                            if (index >= 0) {
                                editorDocuments[index] = editorDocuments[index].copy(content = content)
                                true
                            } else false
                        } else {
                            try {
                                val index = editorDocuments.indexOfFirst { it.path == path }
                                if (index < 0) return@CodeEditorScreen false
                                val document = editorDocuments[index]
                                if (!serverReachable) {
                                    workspaceStore.saveLocalText(path, content, document.sha256, document.languageLabel)
                                    editorDocuments[index] = document.copy(content = content)
                                    workspaceRevision += 1
                                    WorkspaceSyncScheduler.enqueue(context)
                                    serverError = "Saved securely on this phone · waiting for connection to sync."
                                    true
                                } else {
                                    val latestSha = repository.saveFile(path, content, document.sha256)
                                    workspaceStore.cacheRemoteText(path, content, latestSha, document.languageLabel)
                                    workspaceRevision += 1
                                    editorDocuments[index] = document.copy(content = content, sha256 = latestSha)
                                    runCatching { repository.fileTree() }
                                        .onSuccess { fileDraft = it }
                                        .onFailure { serverError = it.message ?: "File saved, but the Files list could not refresh." }
                                    true
                                }
                            } catch (error: Exception) {
                                serverError = error.message ?: "Could not save this file."
                                false
                            }
                        }
                    }
                    ,connected = connected,
                    diagnostics = if (previewMode) {
                        listOf(
                            EditorDiagnostic(
                                severity = "warning",
                                message = "Preview sample: validate the owner allowlist before enabling this command.",
                                line = 3,
                                column = 1
                            )
                        )
                    } else editorDiagnosticsByPath[activeEditorPath]?.diagnostics.orEmpty(),
                    diagnosticsState = if (previewMode) "preview" else editorDiagnosticsStateByPath[activeEditorPath] ?: "not-run",
                    onRunDiagnostics = { path, content ->
                        if (previewMode) {
                            editorDiagnosticsStateByPath = editorDiagnosticsStateByPath + (path to "preview")
                        } else if (connected) {
                            editorDiagnosticRequestId += 1
                            val requestId = editorDiagnosticRequestId
                            editorDiagnosticsStateByPath = editorDiagnosticsStateByPath + (path to "checking")
                            connectionScope.launch {
                                try {
                                    val result = repository.diagnoseSource(path, content)
                                    if (requestId == editorDiagnosticRequestId && activeEditorPath == path) {
                                        editorDiagnosticsByPath = editorDiagnosticsByPath + (path to result)
                                        editorDiagnosticsStateByPath = editorDiagnosticsStateByPath + (path to if (result.supported) "ready" else "unsupported")
                                    }
                                } catch (error: Exception) {
                                    if (requestId == editorDiagnosticRequestId && activeEditorPath == path) {
                                        editorDiagnosticsStateByPath = editorDiagnosticsStateByPath + (path to "failed")
                                        serverError = error.message ?: "Source diagnostics failed."
                                    }
                                }
                            }
                        } else {
                            editorDiagnosticsStateByPath = editorDiagnosticsStateByPath + (path to "failed")
                        }
                    },
                    consoleEntries = if (previewMode) {
                        listOf(
                            ServerActivityEntry(
                                id = "preview-console-1",
                                timestamp = "Preview · 08:21:14",
                                level = "info",
                                source = "preview",
                                message = "Sample editor workspace loaded.",
                                details = "{}"
                            ),
                            ServerActivityEntry(
                                id = "preview-console-2",
                                timestamp = "Preview · 08:21:19",
                                level = "warn",
                                source = "preview",
                                message = "Sample diagnostic: owner allowlist should be configured.",
                                details = "{\"path\":\"admin/auth.js\",\"line\":3}"
                            ),
                            ServerActivityEntry(
                                id = "preview-console-3",
                                timestamp = "Preview · 08:21:25",
                                level = "info",
                                source = "preview",
                                message = "Preview mode is isolated; no server commands were executed.",
                                details = "{}"
                            )
                        )
                    } else activityRows,
                    onRefreshConsole = {
                        if (connected) {
                            connectionScope.launch {
                                runCatching { activityRows = repository.activity(100) }
                                    .onFailure { serverError = it.message ?: "Could not refresh server activity." }
                            }
                        }
                    },
                    onClearConsole = {
                        if (connected) {
                            connectionScope.launch {
                                runCatching {
                                    repository.clearActivity()
                                    activityRows = repository.activity(100)
                                }.onFailure { serverError = it.message ?: "Could not clear server activity." }
                            }
                        }
                    }
                )
                activeConversation != null -> ConversationScreen(
                    conversation = activeConversation!!,
                    localHistoryLoaded = previewMode || (activeConversation?.key?.let { localHistoryLoaded[it] } == true),
                    localHistoryError = activeConversation?.key?.let { localHistoryErrors[it] }.orEmpty().ifBlank { if (localChatRepository == null) localChatStorageError else "" },
                    syncing = activeConversation?.key?.let { syncInProgress[it] } == true,
                    syncError = activeConversation?.key?.let { syncErrors[it] }.orEmpty(),
                    messages = if (previewMode) previewMessages.filter { it.key == activeConversation!!.key } else activeMessages,
                    connected = if (previewMode) true else currentAccountState?.connected == true,
                    canQueueText = previewMode || (localChatRepository != null && connectionManager.hasSavedSession()),
                    canQueueMedia = !previewMode && localChatRepository != null && connectionManager.hasSavedSession(),
                    voiceRecording = voiceRecording,
                    onLoadAvatar = { chat ->
                        if (previewMode || !connected) null else repository.whatsappAvatarBytes(chat)
                    },
                    aiReplyAvailable = !previewMode && aiReplyAvailable,
                    onGenerateAiReply = { message, quotedMessage, tone, instruction ->
                        repository.generateAiReply(message, quotedMessage, tone, instruction)
                    },
                    mediaRequestsAvailable = connected,
                    appearance = chatAppearanceStore.resolve(activeConversation!!.key.account, activeConversation!!.key.jid),
                    hasOlderMessages = !previewMode && hasOlderMessages,
                    loadingOlderMessages = loadingOlderMessages,
                    autoDownloadImages = chatAppearanceStore.resolve(activeConversation!!.key.account, activeConversation!!.key.jid).autoDownloadImages,
                    autoDownloadVideoPreviews = chatAppearanceStore.resolve(activeConversation!!.key.account, activeConversation!!.key.jid).autoDownloadVideoPreviews,
                    onSyncConversation = {
                        val target = activeConversation
                        if (target != null && !previewMode && connected) {
                            connectionScope.launch {
                                try {
                                    publishMessages(target.key, refreshConversationIncrementally(target))
                                    serverError = ""
                                } catch (error: Exception) {
                                    serverError = error.message ?: "Conversation sync failed."
                                }
                            }
                        }
                    },
                    onLoadOlderMessages = {
                        val target = activeConversation
                        if (target != null && !previewMode && connected) {
                            connectionScope.launch {
                                loadingOlderByConversation[target.key] = true
                                try {
                                    val before = localChatRepository?.oldestCursor(target.key)
                                        ?: messagesByConversation[target.key].orEmpty().minWithOrNull(compareBy<ChatMessage> { it.timestampMillis }.thenBy { it.messageId })
                                            ?.let { LocalChatRepository.MessageCursor(it.timestampMillis, it.messageId) }
                                    if (before != null && before.timestampMillis > 0L) {
                                        val page = repository.syncMessages(
                                            target,
                                            beforeMillis = before.timestampMillis,
                                            beforeMessageId = before.messageId,
                                            limit = 100
                                        )
                                        localChatRepository?.recordOlderPage(target.key, page.messages, page.hasOlder)
                                        localChatRepository?.applyDeletedMessages(target.key, page.deletedMessageIds)
                                        localChatRepository?.applyRemoteDeletedMessages(
                                            target.key,
                                            page.remoteDeletedMessages.map { it.messageId to it.deletedAtMillis }
                                        )
                                        publishMessages(target.key, localChatRepository?.messages(target.key)
                                            ?: (page.messages + messagesByConversation[target.key].orEmpty()).distinctBy { it.messageId }.sortedBy { it.timestampMillis })
                                        olderPagesByConversation[target.key] = page.hasOlder
                                    } else {
                                        olderPagesByConversation[target.key] = false
                                    }
                                } catch (error: Exception) {
                                    serverError = error.message ?: "Older messages could not be loaded."
                                } finally {
                                    loadingOlderByConversation[target.key] = false
                                }
                            }
                        }
                    },
                    onBack = { activeConversation = null },
                    onCreatePoll = { name, options, selectableCount ->
                        val target = activeConversation
                        if (target != null && !previewMode && currentAccountState?.connected == true) {
                            connectionScope.launch {
                                try {
                                    repository.createPoll(target, name, options, selectableCount)
                                    publishMessages(target.key, refreshConversationIncrementally(target))
                                    chatsByAccount[target.key.account] = repository.chats(target.key.account)
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Poll could not be created.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onVotePoll = { message, selectedOptions ->
                        val target = activeConversation
                        if (target != null && !previewMode && currentAccountState?.connected == true) {
                            connectionScope.launch {
                                try {
                                    repository.votePoll(target, message, selectedOptions)
                                    publishMessages(target.key, refreshConversationIncrementally(target))
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Poll vote could not be sent.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onSend = { text, replyTo ->
                        val target = activeConversation
                        if (previewMode && target != null) {
                            previewMessages.add(
                                ChatMessage(
                                    key = target.key,
                                    messageId = "preview-out-${System.nanoTime()}",
                                    direction = MessageDirection.OUTGOING,
                                    kind = MessageKind.TEXT,
                                    text = text,
                                    timestampMillis = System.currentTimeMillis(),
                                    status = MessageStatus.SENT
                                )
                            )
                        } else if (target != null) {
                            connectionScope.launch {
                                try {
                                    val local = localChatRepository
                                        ?: error("Local encrypted message storage is unavailable. The message was not sent.")
                                    val clientMessageId = local.enqueueTextMessage(
                                        target, text, replyTo?.messageId
                                    )
                                    publishMessages(target.key, local.messages(target.key))
                                    if (connected && currentAccountState?.connected == true) {
                                        flushQueuedTextMessage(target, clientMessageId)
                                    }
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Message could not be queued.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onRetryOutgoingMessage = { message ->
                        val target = activeConversation
                        val clientMessageId = message.messageId.removePrefix("local-")
                        if (target == null || !connected || currentAccountState?.connected != true) {
                            Toast.makeText(context, "Connect this WhatsApp account before retrying the queued message.", Toast.LENGTH_SHORT).show()
                        } else {
                            connectionScope.launch {
                                try {
                                    val local = localChatRepository ?: error("Local encrypted outgoing-message queue is unavailable.")
                                    val queuedMedia = local.outgoingMediaMessage(target.key, clientMessageId)
                                    if (queuedMedia?.state == "FAILED") {
                                        local.updateOutgoingMedia(target.key, clientMessageId, "PENDING", null)
                                        publishMessages(target.key, local.messages(target.key))
                                        flushQueuedMediaMessage(target, clientMessageId)
                                    } else {
                                        val queued = local.outgoingMessage(target.key, clientMessageId)
                                        if (queued?.state == "FAILED") {
                                            local.updateOutgoingMessage(target.key, clientMessageId, "PENDING", null)
                                            publishMessages(target.key, local.messages(target.key))
                                            flushQueuedTextMessage(target, clientMessageId)
                                        }
                                    }
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Queued message could not be retried.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onAttach = {
                        if (!previewMode && localChatRepository != null && connectionManager.hasSavedSession()) {
                            chatAttachmentLauncher.launch(arrayOf("image/*", "video/*", "audio/*", "application/*"))
                        } else {
                            Toast.makeText(context, "Sign in to Aharane to keep attachments in your encrypted outbox.", Toast.LENGTH_SHORT).show()
                        }
                    },
                    onPickSticker = {
                        if (!previewMode) {
                            chatStickerLauncher.launch(arrayOf("image/webp"))
                        } else {
                            Toast.makeText(context, "Preview mode cannot edit the local sticker tray.", Toast.LENGTH_SHORT).show()
                        }
                    },
                    stickers = stickerEntries,
                    onSendSticker = { entry ->
                        val target = activeConversation
                        if (target != null && !previewMode && localChatRepository != null && connectionManager.hasSavedSession()) {
                            connectionScope.launch {
                                try {
                                    val bytes = stickerLibrary.read(entry)
                                    enqueueOutgoingMedia(target, bytes, "image/webp", entry.id + ".webp", "")
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Sticker could not be sent.", Toast.LENGTH_LONG).show()
                                }
                            }
                        } else {
                            Toast.makeText(context, "Sign in to Aharane to send stickers.", Toast.LENGTH_SHORT).show()
                        }
                    },
                    onDeleteSticker = { entry ->
                        connectionScope.launch {
                            try {
                                stickerLibrary.remove(entry)
                                stickerEntries = stickerLibrary.list()
                            } catch (error: Exception) {
                                Toast.makeText(context, error.message ?: "Sticker could not be removed.", Toast.LENGTH_LONG).show()
                            }
                        }
                    },
                    onReuseSticker = { sticker ->
                        val target = activeConversation
                        if (target != null && !previewMode && localChatRepository != null) {
                            connectionScope.launch {
                                try {
                                    val bytes = obtainCachedOrRemoteMedia(target, sticker)
                                    enqueueOutgoingMedia(
                                        target, bytes, "image/webp",
                                        sticker.mediaFileName ?: "sticker.webp"
                                    )
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Sticker could not be reused.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onRecordVoice = {
                        if (previewMode || localChatRepository == null || !connectionManager.hasSavedSession()) {
                            Toast.makeText(context, "Sign in to Aharane to queue a voice note securely.", Toast.LENGTH_SHORT).show()
                        } else if (voiceRecording) {
                            stopAndSendVoiceNote()
                        } else if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            startVoiceRecording()
                        } else {
                            pendingVoiceStart = true
                            microphonePermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    },
                    onCancelVoiceRecording = {
                        voiceRecorder?.cancel()
                        voiceRecorder = null
                        voiceRecording = false
                        Toast.makeText(context, "Voice note discarded.", Toast.LENGTH_SHORT).show()
                    },
                    onKeepMediaOffline = { message ->
                        val target = activeConversation
                        if (previewMode || target == null || message.isViewOnce) {
                            Toast.makeText(context, "This media cannot be saved in Preview or from a view-once message.", Toast.LENGTH_SHORT).show()
                        } else {
                            connectionScope.launch {
                                runCatching { obtainCachedOrRemoteMedia(target, message, requireSavedCopy = true) }
                                    .onSuccess {
                                        Toast.makeText(context, "Media saved on this phone.", Toast.LENGTH_SHORT).show()
                                    }
                                    .onFailure {
                                        Toast.makeText(context, "Media could not be saved on this phone.", Toast.LENGTH_LONG).show()
                                    }
                            }
                        }
                    },
                    onOpenMedia = { message ->
                        if (previewMode) {
                            Toast.makeText(context, "Preview mode does not contain the original attachment bytes.", Toast.LENGTH_SHORT).show()
                        } else {
                            connectionScope.launch {
                                try {
                                    val target = activeConversation ?: return@launch
                                    val bytes = obtainCachedOrRemoteMedia(target, message)
                                    val mime = message.mediaMimeType.orEmpty()
                                    when {
                                        mime.startsWith("image/") -> {
                                            mediaVideoFile?.delete()
                                            mediaVideoFile = null
                                            showImageBytes(
                                                bytes,
                                                message.mediaFileName.orEmpty(),
                                                onBitmap = {
                                                    mediaTitle = message.mediaFileName.orEmpty()
                                                    mediaImage = it
                                                    mediaMessageError = ""
                                                },
                                                onError = {
                                                    mediaTitle = message.mediaFileName.orEmpty()
                                                    mediaMessageError = it
                                                }
                                            )
                                        }
                                        mime.startsWith("video/") -> {
                                            mediaImage = null
                                            mediaMessageError = ""
                                            mediaTitle = message.mediaFileName.orEmpty().ifBlank { "Video" }
                                            mediaVideoFile?.delete()
                                            mediaVideoFile = withContext(Dispatchers.IO) {
                                                File.createTempFile("aharane-chat-media-", ".mp4", context.cacheDir)
                                                    .apply { writeBytes(bytes) }
                                            }
                                        }
                                        else -> openExternalAttachment(bytes, message.mediaFileName ?: "attachment", mime)
                                    }
                                } catch (error: Exception) {
                                    serverError = error.message ?: "Media could not be opened."
                                }
                            }
                        }
                    },
                    onStarMessage = { message ->
                        val source = activeConversation
                        if (!previewMode && source != null && source.key == message.key) {
                            connectionScope.launch {
                                try {
                                    repository.star(source, message, !message.isStarred)
                                    publishMessages(source.key, refreshConversationIncrementally(source))
                                    starredPreviews = repository.starredPreviews(source.key.account)
                                    Toast.makeText(
                                        context,
                                        if (message.isStarred) "Message unstarred." else "Message starred.",
                                        Toast.LENGTH_SHORT
                                    ).show()
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Could not update starred message.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onReactMessage = { message, emoji ->
                        val source = activeConversation
                        if (!previewMode && source != null && source.key == message.key) {
                            connectionScope.launch {
                                try {
                                    repository.react(source, message, emoji)
                                    publishMessages(source.key, refreshConversationIncrementally(source))
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Could not react to this message.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onForwardMessage = { message, target ->
                        val source = activeConversation
                        if (!previewMode && source != null && source.key == message.key) {
                            connectionScope.launch {
                                try {
                                    repository.forwardMessage(source, message, target)
                                    publishMessages(source.key, refreshConversationIncrementally(source))
                                    Toast.makeText(context, "Message forwarded.", Toast.LENGTH_SHORT).show()
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Could not forward this message.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onDeleteMessage = { message ->
                        val source = activeConversation
                        if (!previewMode && source != null && source.key == message.key) {
                            connectionScope.launch {
                                try {
                                    repository.deleteMessage(source, message)
                                    publishMessages(source.key, refreshConversationIncrementally(source))
                                    chatsByAccount[source.key.account] = localChatRepository?.saveConversations(repository.chats(source.key.account))
                                        ?: repository.chats(source.key.account)
                                    Toast.makeText(context, "Message deleted.", Toast.LENGTH_SHORT).show()
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Could not delete this message.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onCopyMessage = { message ->
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        val value = message.text.ifBlank { message.mediaFileName ?: message.kind.name.lowercase() }
                        clipboard.setPrimaryClip(ClipData.newPlainText("Aharane message", value))
                        Toast.makeText(context, "Copied.", Toast.LENGTH_SHORT).show()
                    },
                    forwardTargets = chatsByAccount[activeConversation!!.key.account].orEmpty(),
                    mediaPreviews = inlineMediaPreviews,
                    mediaPreviewErrors = inlineMediaPreviewErrors,
                    audioFiles = audioFiles,
                    audioLoading = audioLoading,
                    audioErrors = audioErrors,
                    audioWaveforms = audioWaveforms,
                    animatedMediaFiles = animatedMediaFiles,
                    videoFiles = videoFiles,
                    videoLoading = videoLoading,
                    videoErrors = videoErrors,
                    onLoadMediaPreview = { message ->
                        val key = mediaCacheKey(message)
                        if (previewMode) {
                            inlineMediaPreviewErrors = inlineMediaPreviewErrors + message.messageId
                        } else if (key !in inlineMediaPreviews && message.messageId !in inlineMediaPreviewErrors) {
                            connectionScope.launch {
                                try {
                                    val target = activeConversation ?: return@launch
                                    val bytes = obtainCachedOrRemoteMedia(target, message)
                                    val mime = message.mediaMimeType.orEmpty()
                                    var animatedFile: File? = null
                                    val canAnimate = Build.VERSION.SDK_INT >= 28 &&
                                        (mime.equals("image/gif", true) ||
                                            (message.kind == MessageKind.STICKER && mime.equals("image/webp", true)))
                                    if (canAnimate) {
                                        val extension = if (mime.equals("image/gif", true)) "gif" else "webp"
                                        animatedFile = File.createTempFile("aharane-animated-media-", ".$extension", context.cacheDir)
                                        withContext(Dispatchers.IO) { animatedFile!!.writeBytes(bytes) }
                                        animatedMediaFiles = animatedMediaFiles + (key to animatedFile!!)
                                    }
                                    val bitmap = withContext(Dispatchers.IO) {
                                        if (mime.startsWith("video/")) {
                                            val extension = message.mediaFileName?.substringAfterLast('.', "mp4")
                                                ?.takeIf { it.matches(Regex("[A-Za-z0-9]{2,5}")) } ?: "mp4"
                                            val previewFile = File.createTempFile("aharane-video-preview-", ".$extension", context.cacheDir)
                                            try {
                                                previewFile.writeBytes(bytes)
                                                val retriever = MediaMetadataRetriever()
                                                try {
                                                    retriever.setDataSource(previewFile.absolutePath)
                                                    retriever.getFrameAtTime(750_000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)?.asImageBitmap()
                                                } finally {
                                                    retriever.release()
                                                }
                                            } finally {
                                                previewFile.delete()
                                            }
                                        } else {
                                            val options = BitmapFactory.Options().apply { inSampleSize = 2 }
                                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.asImageBitmap()
                                        }
                                    }
                                    if (bitmap == null && animatedFile == null) {
                                        inlineMediaPreviewErrors = inlineMediaPreviewErrors + message.messageId
                                    } else {
                                        if (bitmap != null) inlineMediaPreviews = inlineMediaPreviews + (key to bitmap)
                                        inlineMediaPreviewErrors = inlineMediaPreviewErrors - message.messageId
                                    }
                                } catch (error: Exception) {
                                    inlineMediaPreviewErrors = inlineMediaPreviewErrors + message.messageId
                                    serverError = error.message ?: "Media preview is unavailable."
                                }
                            }
                        }
                    },
                    onLoadVideo = { message ->
                        val key = mediaCacheKey(message)
                        if (previewMode) {
                            videoErrors = videoErrors + (message.messageId to "Preview mode does not include original video bytes.")
                        } else if (key !in videoFiles && message.messageId !in videoLoading) {
                            videoLoading = videoLoading + message.messageId
                            connectionScope.launch {
                                var temporary: File? = null
                                try {
                                    val target = activeConversation ?: return@launch
                                    val bytes = obtainCachedOrRemoteMedia(target, message)
                                    val extension = message.mediaFileName?.substringAfterLast('.', "")
                                        ?.takeIf { it.matches(Regex("[A-Za-z0-9]{2,5}")) } ?: "mp4"
                                    temporary = File.createTempFile("aharane-inline-video-", ".$extension", context.cacheDir)
                                    withContext(Dispatchers.IO) { temporary!!.writeBytes(bytes) }
                                    videoFiles = videoFiles + (key to temporary!!)
                                    videoErrors = videoErrors - message.messageId
                                } catch (error: Exception) {
                                    temporary?.delete()
                                    videoErrors = videoErrors + (message.messageId to (error.message ?: "Video could not be loaded."))
                                } finally {
                                    videoLoading = videoLoading - message.messageId
                                }
                            }
                        }
                    },
                    onLoadAudio = { message ->
                        val key = mediaCacheKey(message)
                        if (previewMode) {
                            audioErrors = audioErrors + (message.messageId to "Preview audio bytes are not bundled.")
                        } else if (key !in audioFiles && message.messageId !in audioLoading) {
                            audioLoading = audioLoading + message.messageId
                            connectionScope.launch {
                                try {
                                    val target = activeConversation ?: return@launch
                                    val bytes = obtainCachedOrRemoteMedia(target, message)
                                    val extension = message.mediaFileName?.substringAfterLast('.', "")
                                        ?.takeIf { it.matches(Regex("[A-Za-z0-9]{2,5}")) }
                                        ?: if (message.isVoiceNote) "ogg" else "audio"
                                    val file = File.createTempFile("aharane-audio-", ".$extension", context.cacheDir)
                                    withContext(Dispatchers.IO) { file.writeBytes(bytes) }
                                    val waveform = withContext(Dispatchers.IO) { AudioWaveformDecoder.decode(file) }
                                    audioFiles = audioFiles + (key to file)
                                    if (waveform.isNotEmpty()) audioWaveforms = audioWaveforms + (key to waveform)
                                    audioErrors = audioErrors - message.messageId
                                } catch (error: Exception) {
                                    audioErrors = audioErrors + (message.messageId to (error.message ?: "Audio could not be downloaded."))
                                } finally {
                                    audioLoading = audioLoading - message.messageId
                                }
                            }
                        }
                    },
                    onDownloadMedia = { message ->
                        if (previewMode) {
                            Toast.makeText(context, "Preview mode does not contain downloadable sample attachments.", Toast.LENGTH_SHORT).show()
                        } else {
                            connectionScope.launch {
                                try {
                                    val target = activeConversation ?: return@launch
                                    pendingMediaDownload = obtainCachedOrRemoteMedia(target, message)
                                    pendingMediaDownloadName = message.mediaFileName ?: "aharane-attachment"
                                    downloadMediaLauncher.launch(pendingMediaDownloadName)
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Attachment could not be downloaded.", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    },
                    onOpenLocation = { message ->
                        val match = Regex("""(?im)^\s*(?:coordinates\s*:\s*)?(-?\d{1,3}(?:\.\d+)?)[,\s]+(-?\d{1,3}(?:\.\d+)?)\s*$""")
                            .find(message.text)
                        val latitude = match?.groupValues?.getOrNull(1)?.toDoubleOrNull()
                        val longitude = match?.groupValues?.getOrNull(2)?.toDoubleOrNull()
                        if (latitude != null && longitude != null && latitude in -90.0..90.0 && longitude in -180.0..180.0) {
                            val uri = Uri.parse("geo:$latitude,$longitude?q=$latitude,$longitude")
                            val map = Intent(Intent.ACTION_VIEW, uri)
                            runCatching { context.startActivity(map) }
                                .onFailure { Toast.makeText(context, it.message ?: "No map app can open this location.", Toast.LENGTH_LONG).show() }
                        } else {
                            Toast.makeText(context, "This location message did not include readable coordinates.", Toast.LENGTH_LONG).show()
                        }
                    },
                    searchResults = conversationSearchResults,
                    onSearchChanged = { query, fromMillis, toMillis ->
                        conversationSearchRequestId += 1
                        val requestId = conversationSearchRequestId
                        val target = activeConversation
                        if (previewMode || target == null || (query.length < 2 && fromMillis == 0L && toMillis == 0L)) {
                            conversationSearchResults = null
                        } else {
                            connectionScope.launch {
                                val cached = runCatching {
                                    localChatRepository?.search(target.key.account, query, target.key.jid, fromMillis, toMillis).orEmpty()
                                }.getOrDefault(emptyList())
                                if (requestId == conversationSearchRequestId && activeConversation?.key == target.key) {
                                    conversationSearchResults = cached
                                }
                                if (connected && query.length >= 2) {
                                    try {
                                        val remote = repository.searchMessages(target, query).filter {
                                            (fromMillis == 0L || it.timestampMillis >= fromMillis) &&
                                                (toMillis == 0L || it.timestampMillis <= toMillis)
                                        }
                                        localChatRepository?.saveMessages(target, remote)
                                        if (requestId == conversationSearchRequestId && activeConversation?.key == target.key) {
                                            conversationSearchResults = (cached + remote).distinctBy { it.messageId }.sortedByDescending { it.timestampMillis }
                                        }
                                    } catch (error: Exception) {
                                        if (requestId == conversationSearchRequestId && activeConversation?.key == target.key) {
                                            serverError = error.message ?: "Search is unavailable right now."
                                        }
                                    }
                                }
                            }
                        }
                    },
                    onViewOnce = { message ->
                        if (previewMode) {
                            Toast.makeText(context, "Preview mode does not contain view-once media bytes.", Toast.LENGTH_SHORT).show()
                        } else if (!connected) {
                            Toast.makeText(context, "Reconnect the selected WhatsApp account to open view-once media.", Toast.LENGTH_SHORT).show()
                        } else if (message.messageId !in openedViewOnceIds) {
                            connectionScope.launch {
                                try {
                                    val bytes = repository.viewOnceMedia(message.key.account, message)
                                    openedViewOnceIds.add(message.messageId)
                                    val mime = message.mediaMimeType.orEmpty()
                                    if (mime.startsWith("video/")) {
                                        viewOnceVideoFile?.delete()
                                        val extension = message.mediaFileName?.substringAfterLast('.', "mp4")
                                            ?.takeIf { it.matches(Regex("[A-Za-z0-9]{2,5}")) } ?: "mp4"
                                        val file = File.createTempFile("aharane-view-once-", ".$extension", context.cacheDir)
                                        withContext(Dispatchers.IO) { file.writeBytes(bytes) }
                                        viewOnceVideoFile = file
                                    } else {
                                        showImageBytes(
                                            bytes,
                                            "View-once media",
                                            onBitmap = { mediaTitle = "View-once media"; mediaImage = it; mediaMessageError = "" },
                                            onError = { mediaTitle = "View-once media"; mediaMessageError = it }
                                        )
                                    }
                                } catch (error: Exception) {
                                    serverError = error.message ?: "View-once media is no longer available."
                                }
                            }
                        } else {
                            Toast.makeText(context, "This view-once media was already opened.", Toast.LENGTH_SHORT).show()
                        }
                    }
                )
                configurationOpen -> ConfigurationScreen(
                    previewMode = previewMode,
                    connected = connected,
                    serverValues = environmentRows.associate { it.key to it.value } + mapOf(
                        "PRIVATE_OWNER_NUMBER" to owners.privateOwnerNumber,
                        "PUBLIC_OWNER_NUMBER" to owners.publicOwnerNumber
                    ),
                    ownerNumberValue = if (accountName == ChatAccount.PRIVATE.name) owners.privateOwnerNumber else owners.publicOwnerNumber,
                    onBack = { configurationOpen = false },
                    onEditConfig = {
                        editorFromConfiguration = true
                        configurationOpen = false
                        if (previewMode) openPreviewDocument("config.js")
                        else openSourceDocument("src/index.js")
                    },
                    onSave = { profile, values ->
                        if (previewMode || !connected) {
                            Toast.makeText(context, "Preview mode cannot save to a server.", Toast.LENGTH_SHORT).show()
                            false
                        } else {
                        val updatedOwners = if (profile == "Private") {
                            owners.copy(privateOwnerNumber = values["PRIVATE_OWNER_NUMBER"] ?: owners.privateOwnerNumber)
                        } else {
                            owners.copy(publicOwnerNumber = values["PUBLIC_OWNER_NUMBER"] ?: owners.publicOwnerNumber)
                        }
                        repository.saveOwnerSettings(updatedOwners)
                        val nextEnvironment = environmentRows.map { row ->
                            val nextValue = values[row.key]
                            if (row.readOnly || nextValue == null) row else row.copy(value = nextValue)
                        }
                        repository.saveEnvironment(nextEnvironment)
                        owners = repository.ownerSettings()
                        environmentRows = repository.environment()
                        true
                        }
                    }
                )
                else -> HorizontalPager(
                    state = tabPagerState,
                    userScrollEnabled = currentDestination != MainDestination.CHATS,
                    modifier = Modifier.fillMaxSize()
                ) { page ->
                    val destination = MainDestination.entries[page]
                    when (destination) {
                    MainDestination.HOME -> HomeScreen(
                        onOpenChats = { destinationName = MainDestination.CHATS.name },
                        onOpenMore = { destinationName = MainDestination.MORE.name; morePage = "more" },
                        onOpenConfiguration = { configurationOpen = true },
                        onOpenCommandBuilder = { commandBuilderOpen = true },
                        onOpenActivity = { destinationName = MainDestination.MORE.name; morePage = "activity" },
                        serviceConnected = connected,
                        serviceDegraded = connected && serverError.isNotBlank(),
                        serviceSubtitle = when {
                            previewMode -> "Preview only"
                            !connected -> "Not connected to Aharane service"
                            serverError.isNotBlank() -> "Server connected · some features unavailable"
                            else -> "Connected to Aharane server"
                        },
                        privateAccountStatus = if (previewMode) "Preview session" else runtime?.privateAccount?.let(::accountStateLabel) ?: "Status not loaded",
                        publicAccountStatus = if (previewMode) "Preview session" else runtime?.publicAccount?.let(::accountStateLabel) ?: "Status not loaded",
                        privateActionLabel = if (previewMode) "Preview" else runtime?.privateAccount?.let(::accountActionLabel) ?: "Link account",
                        publicActionLabel = if (previewMode) "Preview" else runtime?.publicAccount?.let(::accountActionLabel) ?: "Link account",
                        metricsAvailable = messageMetrics != null && connected,
                        messagesLast24h = messageMetrics?.messagesLast24h ?: 0,
                        hourlyMessageCounts = messageMetrics?.hourlyMessages ?: emptyList(),
                        monthUtc = messageMetrics?.monthUtc ?: "",
                        monthlyDataSince = messageMetrics?.availableSince,
                        dailySent = messageMetrics?.dailySent ?: emptyList(),
                        dailyReceived = messageMetrics?.dailyReceived ?: emptyList(),
                        sentThisMonth = messageMetrics?.sentThisMonth ?: 0,
                        receivedThisMonth = messageMetrics?.receivedThisMonth ?: 0,
                        onAccountAction = { target ->
                            if (previewMode) {
                                openPairingScreen(target)
                            } else {
                                connectionScope.launch {
                                    try {
                                        beginAccountLink(target)
                                    } catch (error: Exception) {
                                        pairingAccount = null
                                        Toast.makeText(context, error.message ?: "Account action failed.", Toast.LENGTH_LONG).show()
                                    }
                                }
                            }
                        },
                        recentActivity = if (previewMode) DesignPreviewFixtures.activity else activityRows.take(3).map { it.message }
                    )
                    MainDestination.CHATS -> ChatsScreen(
                        account = selectedAccount,
                        onAccountSelected = { accountName = it.name },
                        filter = selectedFilter,
                        onFilterSelected = { filterName = it.name },
                        conversations = currentChats,
                        accountConnected = if (previewMode) true else runtime?.let { if (selectedAccount == ChatAccount.PRIVATE) it.privateAccount.connected else it.publicAccount.connected } == true,
                        onConnectAccount = {
                            if (previewMode) {
                                openPairingScreen(selectedAccount)
                            } else if (connected) {
                                connectionScope.launch {
                                    try {
                                        beginAccountLink(selectedAccount)
                                    } catch (error: Exception) {
                                        Toast.makeText(context, error.message ?: "Account pairing could not start.", Toast.LENGTH_LONG).show()
                                    }
                                }
                            }
                        },
                        onLoadChannels = { account ->
                            if (previewMode || !connected) JSONObject().put("supported", false).put("reason", "Connect a real paired session to load Channels.")
                            else repository.subscribedChannels(account)
                        },
                        onLoadChannelUpdates = { account, jid ->
                            if (previewMode || !connected) JSONObject().put("supported", false).put("reason", "Channel updates require a paired session.")
                            else repository.channelUpdates(account, jid)
                        },
                        onConversationSelected = { activeConversation = it },
                        onLoadAvatar = { chat ->
                            if (previewMode || !connected) null else repository.whatsappAvatarBytes(chat)
                        },
                        onChatAction = { chat, action ->
                            if (previewMode) return@ChatsScreen
                            connectionScope.launch {
                                try {
                                    when (action) {
                                        "pin" -> repository.setChatPreferences(chat.key.account, chat.key.jid, pinned = true)
                                        "unpin" -> repository.setChatPreferences(chat.key.account, chat.key.jid, pinned = false)
                                        "mute" -> repository.setChatPreferences(chat.key.account, chat.key.jid, muted = true)
                                        "unmute" -> repository.setChatPreferences(chat.key.account, chat.key.jid, muted = false)
                                        "archive" -> repository.archive(chat, true)
                                        "unarchive" -> repository.archive(chat, false)
                                        "unread" -> repository.markUnread(chat)
                                    }
                                    chatsByAccount[chat.key.account] = repository.chats(chat.key.account)
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Chat action failed.", Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        showIndividuals = showIndividualChats,
                        showGroups = showGroupChats,
                        savedChatTheme = chatAppearance.optString("theme", "system"),
                        savedShowAvatars = chatAppearance.optBoolean("showAvatars", true),
                        savedShowPreviews = chatAppearance.optBoolean("showPreviews", true),
                        savedShowTimestamps = chatAppearance.optBoolean("showTimestamps", true),
                        messageSearchResults = inboxMessageSearchResults,
                        onInboxSearchChanged = { query, fromMillis, toMillis ->
                            val account = selectedAccount
                            inboxSearchRequestId += 1
                            val requestId = inboxSearchRequestId
                            if (query.isBlank() && fromMillis == 0L && toMillis == 0L) {
                                inboxMessageSearchResults = emptyList()
                            } else {
                                connectionScope.launch {
                                    val matches = if (previewMode) {
                                        previewMessages.filter { message ->
                                            message.key.account == account &&
                                                (query.isBlank() ||
                                                    message.text.contains(query, true) ||
                                                    message.senderName.orEmpty().contains(query, true) ||
                                                    message.mediaFileName.orEmpty().contains(query, true)) &&
                                                (fromMillis == 0L || message.timestampMillis >= fromMillis) &&
                                                (toMillis == 0L || message.timestampMillis <= toMillis)
                                        }.sortedByDescending { it.timestampMillis }
                                    } else {
                                        runCatching {
                                            localChatRepository?.search(
                                                account,
                                                query,
                                                fromMillis = fromMillis,
                                                toMillis = toMillis,
                                                limit = 100
                                            ).orEmpty()
                                        }.getOrElse {
                                            localChatStorageError = it.message ?: "Local message search is unavailable."
                                            emptyList()
                                        }
                                    }
                                    // Inbox-wide search is deliberately local-first and
                                    // searches only conversations already saved in Room.
                                    // Avoid fanning one query out into dozens of network requests.
                                    if (requestId == inboxSearchRequestId && selectedAccount == account) {
                                        inboxMessageSearchResults = matches
                                    }
                                }
                            }
                        },
                        onInboxMessageSelected = { message ->
                            connectionScope.launch {
                                val target = chatsByAccount[message.key.account].orEmpty()
                                    .firstOrNull { it.key == message.key }
                                    ?: localChatRepository?.conversations(message.key.account)
                                        ?.firstOrNull { it.key == message.key }
                                if (target != null) {
                                    activeConversation = target
                                } else {
                                    Toast.makeText(context, "The conversation is not available in the saved inbox.", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    )
                    MainDestination.FILES -> FilesScreen(
                        onOpenEngines = { engineLibraryOpen = true },
                        entries = studioFileEntries,
                        connected = connected,
                        initialPath = fileDirectory,
                        onDirectoryChanged = { fileDirectory = it },
                        previewOnly = previewMode,
                        pendingEdits = fileDraft?.pendingEdits == true,
                        changedCount = fileDraft?.changedCount ?: 0,
                        onApplyEdits = {
                            if (previewMode || !connected) {
                                Toast.makeText(context, "Preview mode has no server-side staged edits to apply.", Toast.LENGTH_SHORT).show()
                            } else connectionScope.launch {
                                try {
                                    repository.applyFileEdits()
                                    Toast.makeText(context, "Source changes are being applied. Aharane is restarting.", Toast.LENGTH_LONG).show()
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Could not apply source changes.", Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        onDiscardEdits = {
                            if (previewMode || !connected) {
                                Toast.makeText(context, "Preview mode has no server-side staged edits to discard.", Toast.LENGTH_SHORT).show()
                            } else connectionScope.launch {
                                try {
                                    repository.discardFileEdits()
                                    fileDraft = repository.fileTree()
                                    Toast.makeText(context, "Saved source draft discarded.", Toast.LENGTH_SHORT).show()
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Could not discard source changes.", Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        onEditorVisibility = {
                            editorFromConfiguration = false
                            editorOpen = it
                        },
                        onCreateFile = {
                            if (previewMode || !connected) {
                                Toast.makeText(context, "Preview mode does not create server files.", Toast.LENGTH_SHORT).show()
                            } else {
                                fileDialogMode = "create-file"
                                fileDialogName = ""
                                fileDialogError = ""
                            }
                        },
                        onCreateFolder = {
                            if (previewMode || !connected) {
                                Toast.makeText(context, "Preview mode does not create server folders.", Toast.LENGTH_SHORT).show()
                            } else {
                                fileDialogMode = "create-folder"
                                fileDialogName = ""
                                fileDialogError = ""
                            }
                        },
                        onUpload = {
                            if (previewMode) Toast.makeText(context, "Preview mode does not upload files to a server.", Toast.LENGTH_SHORT).show()
                            else if (connected) uploadLauncher.launch(arrayOf("text/*", "application/json"))
                        },
                        onExportSource = ::exportSource,
                        onEntryAction = ::onFileEntryAction,
                        updatePackages = updatePackages,
                        packageLibraryLoaded = packageLibraryLoaded,
                        updateStatusLabel = updateStatus.optJSONObject("update")?.let { state ->
                            when (state.optString("status", "idle")) {
                                "idle" -> "Current bot version: ${updateStatus.optString("currentVersion").ifBlank { "not reported" }}"
                                "preparing" -> "Preparing update ${state.optString("version")}. Do not stop the server."
                                "awaiting-healthcheck" -> "Release activated · awaiting service startup health check."
                                "succeeded" -> "Update ${state.optString("version")} passed the systemd startup health check."
                                "rolled_back" -> "Update rolled back: ${state.optString("message").ifBlank { "The previous release was restored after the new release failed its health check." }}"
                                "rollback_failed" -> "CRITICAL · automatic rollback failed: ${state.optString("message").ifBlank { "Manual recovery is required." }}"
                                "failed" -> "Deployment failed: ${state.optString("message").ifBlank { "The server reported a failure." }}"
                                else -> "Update status: ${state.optString("status")}"
                            }
                        } ?: if (previewMode) "Preview package library · no deployment service is connected." else "",
                        packageProgressLabel = packageProgressLabel,
                        packageProgress = packageProgress,
                        packageError = packageError,
                        activePackageId = activePackageId,
                        onRefreshPackages = {
                            if (previewMode) {
                                packageProgressLabel = "Preview data only · no server request was made."
                            } else if (connected) {
                                connectionScope.launch {
                                    runCatching {
                                        updatePackages = repository.updatePackages()
                                        updateStatus = repository.updateStatus()
                                    }.onFailure {
                                        packageError = it.message ?: "Could not refresh update packages."
                                    }
                                }
                            }
                        },
                        onUploadPackage = {
                            if (previewMode) {
                                packageProgressLabel = "Preview only · package uploads are disabled for demo data."
                                Toast.makeText(context, "Preview mode does not upload to a server.", Toast.LENGTH_SHORT).show()
                            } else if (connected) {
                                updatePackageLauncher.launch(arrayOf("application/zip", "application/x-zip-compressed"))
                            }
                        },
                        onDeployPackage = { pkg -> deployUpdatePackage(pkg) },
                        onRemovePackage = { pkg -> removeUpdatePackage(pkg) },
                        onBulkAction = { entries, action ->
                            when (action) {
                                "delete" -> {
                                    pendingDeletePaths = entries.map { it.path }
                                    pendingMovePaths = emptyList()
                                    selectedFile = null
                                    fileDialogName = ""
                                    fileDialogError = ""
                                    fileDialogMode = "delete"
                                }
                                "move" -> {
                                    pendingMovePaths = entries.map { it.path }
                                    pendingDeletePaths = emptyList()
                                    selectedFile = null
                                    fileDialogName = ""
                                    fileDialogError = ""
                                    fileDialogMode = "move"
                                }
                                "zip" -> exportSelection(entries.map { it.path })
                            }
                        }
                    )
                    MainDestination.ENVIRONMENT -> EnvironmentScreen(
                        values = environmentValues,
                        connected = connected,
                        onSave = { values ->
                            if (previewMode) {
                                previewEnvironmentValues = values
                                Toast.makeText(context, "Preview ENV values saved on this screen only.", Toast.LENGTH_SHORT).show()
                                true
                            } else if (!connected) {
                                Toast.makeText(context, "Connect to your Aharane server before saving ENV values.", Toast.LENGTH_SHORT).show()
                                false
                            } else {
                                repository.saveEnvironment(values.map {
                                    ServerEnvironmentValue(it.key, it.value, it.readOnly, it.secret, it.valueType)
                                })
                                environmentRows = repository.environment()
                                true
                            }
                        },
                        previewMode = previewMode
                    )
                    MainDestination.MORE -> MoreScreen(
                        themeMode = themeMode,
                        onThemeModeChanged = onThemeModeChanged,
                        accentColor = accentColor,
                        onAccentColorChanged = onAccentColorChanged,
                        interfaceSize = interfaceSize,
                        onInterfaceSizeChanged = onInterfaceSizeChanged,
                        cornerStyle = cornerStyle,
                        onCornerStyleChanged = onCornerStyleChanged,
                        rowSpacing = rowSpacing,
                        onRowSpacingChanged = onRowSpacingChanged,
                        editorTheme = editorTheme,
                        onEditorThemeChanged = onEditorThemeChanged,
                        editorFontSize = editorFontSize,
                        onEditorFontSizeChanged = onEditorFontSizeChanged,
                        editorLineNumbers = editorLineNumbers,
                        onEditorLineNumbersChanged = onEditorLineNumbersChanged,
                        page = morePage,
                        onPageChange = { morePage = it },
                        notesStore = remember(context) { EncryptedNotesStore(context.applicationContext) },
                        updatesRepository = repository,
                        channelsEnabled = connected && !previewMode,
                        onOpenEnvironment = { destinationName = MainDestination.ENVIRONMENT.name; morePage = "more" },
                        onOpenConfiguration = { configurationOpen = true; morePage = "more" },
                        connected = connected,
                        privateAccountStatus = runtime?.privateAccount?.let(::accountStateLabel) ?: "Status not loaded",
                        publicAccountStatus = runtime?.publicAccount?.let(::accountStateLabel) ?: "Status not loaded",
                        ownerNumber = owners.privateOwnerNumber,
                        publicOwnerNumber = owners.publicOwnerNumber,
                        publicBotNumber = owners.publicBotNumber,
                        activityEntries = activityRows.map { "${it.timestamp} · ${it.level.uppercase(Locale.ROOT)} · ${it.source} · ${it.message}" },
                        storageSummary = storageSnapshot?.let { formatBytes(it.usedBytes) } ?: "—",
                        storageTotalSummary = storageSnapshot?.let { formatBytes(it.totalBytes) } ?: "—",
                        storageFreeSummary = storageSnapshot?.let { formatBytes(it.freeBytes) } ?: "—",
                        storageMediaSummary = storageSnapshot?.let { formatBytes(it.mediaBytes) } ?: "—",
                        storageUsageFraction = storageSnapshot?.let {
                            if (it.totalBytes > 0L) it.usedBytes.toFloat() / it.totalBytes.toFloat() else 0f
                        } ?: 0f,
                        largestFiles = serverFiles.asSequence()
                            .filter { !it.isDirectory && it.sizeBytes != null }
                            .sortedByDescending { it.sizeBytes ?: 0L }
                            .take(5)
                            .map { "${it.name} · ${formatBytes(it.sizeBytes ?: 0L)}" }
                            .toList(),
                        folderSummaries = serverFiles.asSequence()
                            .filter { !it.isDirectory && it.sizeBytes != null }
                            .groupBy { it.path.trim('/').split('/').firstOrNull().orEmpty().ifBlank { "Root files" } }
                            .map { (folder, entries) -> "${folder} · ${formatBytes(entries.sumOf { it.sizeBytes ?: 0L })}" }
                            .sortedByDescending { it.substringAfter(" · ") },
                        onAccountAction = { accountId ->
                            val target = ChatAccount.fromApiValue(accountId)
                            if (target != null && previewMode) {
                                openPairingScreen(target)
                            } else if (target != null && connected) {
                                connectionScope.launch {
                                    try {
                                        beginAccountLink(target)
                                    } catch (error: Exception) {
                                        pairingAccount = null
                                        Toast.makeText(context, error.message ?: "Account action failed.", Toast.LENGTH_LONG).show()
                                    }
                                }
                            }
                        },
                        onSaveOwnerSettings = { privateOwner, publicOwner, publicBot ->
                            if (previewMode || !connected) {
                                Toast.makeText(context, "Connect to your Aharane server to save owner settings.", Toast.LENGTH_SHORT).show()
                            } else connectionScope.launch {
                                try {
                                    repository.saveOwnerSettings(
                                        ServerOwnerSettings(privateOwnerNumber = privateOwner, publicOwnerNumber = publicOwner, publicBotNumber = publicBot)
                                    )
                                    owners = repository.ownerSettings()
                                    Toast.makeText(context, "Owner settings saved.", Toast.LENGTH_SHORT).show()
                                } catch (error: Exception) {
                                    Toast.makeText(context, error.message ?: "Owner settings could not be saved.", Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        onClearActivity = {
                            if (!previewMode && connected) connectionScope.launch {
                                runCatching { repository.clearActivity(); activityRows = repository.activity(30) }
                                    .onFailure { Toast.makeText(context, it.message ?: "Could not clear activity.", Toast.LENGTH_LONG).show() }
                            }
                        },
                        onRefreshActivity = {
                            if (!previewMode && connected) connectionScope.launch {
                                runCatching { activityRows = repository.activity(60) }
                                    .onFailure { Toast.makeText(context, it.message ?: "Could not refresh activity.", Toast.LENGTH_LONG).show() }
                            }
                        },
                        onCopyActivity = {
                            val text = activityRows.joinToString("\n") { "${it.timestamp} · ${it.level.uppercase(Locale.ROOT)} · ${it.source} · ${it.message}" }
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            clipboard.setPrimaryClip(ClipData.newPlainText("Aharane activity", text))
                            Toast.makeText(context, "Activity copied.", Toast.LENGTH_SHORT).show()
                        },
                        onExportActivity = {
                            val text = activityRows.joinToString("\n") { "${it.timestamp} · ${it.level.uppercase(Locale.ROOT)} · ${it.source} · ${it.message}" }
                            val share = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_SUBJECT, "Aharane activity export")
                                putExtra(Intent.EXTRA_TEXT, text)
                            }
                            runCatching { context.startActivity(Intent.createChooser(share, "Export activity")) }
                                .onFailure { Toast.makeText(context, it.message ?: "Could not export activity.", Toast.LENGTH_LONG).show() }
                        },
                        onSignOut = {
                            if (previewMode) {
                                Toast.makeText(context, "Preview mode does not sign out of a server.", Toast.LENGTH_SHORT).show()
                            } else connectionScope.launch {
                                runCatching { connectionManager.logout() }
                                    .onFailure { Toast.makeText(context, it.message ?: "Could not sign out.", Toast.LENGTH_LONG).show() }
                                AharaneNotificationScheduler.cancel(context)
                                authenticated = false
                                serverReachable = false
                                runtime = null
                                connectionPassword = ""
                                serverVerified = true
                            }
                        },
                        onChangePassword = { current, new ->
                            if (!previewMode && connected) connectionScope.launch {
                                runCatching { repository.changePassword(current, new) }
                                    .onSuccess { Toast.makeText(context, "Studio password changed.", Toast.LENGTH_SHORT).show() }
                                    .onFailure { Toast.makeText(context, it.message ?: "Password could not be changed.", Toast.LENGTH_LONG).show() }
                            }
                        },
                        selectedChatAccount = selectedAccount,
                        showIndividualChats = showIndividualChats,
                        showGroupChats = showGroupChats,
                        starredItems = if (previewMode) emptyList() else starredPreviews,
                        chatTheme = chatAppearance.optString("theme", "system"),
                        showChatAvatars = chatAppearance.optBoolean("showAvatars", true),
                        showChatPreviews = chatAppearance.optBoolean("showPreviews", true),
                        showChatTimestamps = chatAppearance.optBoolean("showTimestamps", true),
                        chatMessageSize = chatMessageSize,
                        launcherIcon = launcherIcon,
                        onLauncherIconChanged = onLauncherIconChanged,
                        onChatAccountSelected = { accountName = it.name },
                        onVisibilityModeChange = { kind, show ->
                            if (connected) {
                                connectionScope.launch {
                                    try {
                                        repository.setVisibilityModes(
                                            selectedAccount,
                                            showIndividuals = if (kind == "individuals") show else showIndividualChats,
                                            showGroups = if (kind == "groups") show else showGroupChats
                                        )
                                        if (kind == "individuals") showIndividualChats = show else showGroupChats = show
                                        chatsByAccount[selectedAccount] = repository.chats(selectedAccount)
                                    } catch (error: Exception) {
                                        Toast.makeText(context, error.message ?: "Visibility could not be saved.", Toast.LENGTH_LONG).show()
                                    }
                                }
                            }
                        },
                        onChatAppearanceChange = { theme, avatars, previews, timestamps ->
                            runCatching {
                                chatAppearanceStore.setField(selectedAccount, null, "theme", theme)
                                chatAppearanceStore.setField(selectedAccount, null, "showAvatars", avatars.toString())
                                chatAppearanceStore.setField(selectedAccount, null, "showPreviews", previews.toString())
                                chatAppearanceStore.setField(selectedAccount, null, "showTimestamps", timestamps.toString())
                                chatAppearance = chatAppearanceStore.resolve(selectedAccount).toJson()
                                chatAppearanceRevision += 1
                            }.onFailure {
                                Toast.makeText(context, it.message ?: "Chat appearance could not be saved.", Toast.LENGTH_LONG).show()
                            }
                        },
                        onChatMessageSizeChanged = {
                            onChatMessageSizeChanged(it)
                            chatAppearanceStore.setField(selectedAccount, null, "messageSize", it.toString())
                            chatAppearanceRevision += 1
                        },
                        appearanceStore = chatAppearanceStore,
                        appearanceRevision = chatAppearanceRevision,
                        cachedConversations = chatsByAccount[selectedAccount].orEmpty(),
                        mediaCache = encryptedMediaCache,
                        appLockEnabled = appLockEnabled,
                        onAppLockToggle = { enabled ->
                            val activity = generateSequence(context as android.content.Context?) { (it as? ContextWrapper)?.baseContext }
                                .filterIsInstance<MainActivity>().firstOrNull()
                            if (activity?.setAppLockEnabled(enabled) != true && enabled) {
                                Toast.makeText(context, "Set a PIN, pattern or password in Android settings before enabling app lock.", Toast.LENGTH_LONG).show()
                            }
                        },
                        syncingAllChats = syncingAllChats,
                        onClearMediaCache = { targetAccount ->
                            connectionScope.launch {
                                runCatching {
                                    withContext(Dispatchers.IO) {
                                        encryptedMediaCache.clearAccount(targetAccount.apiValue)
                                    }
                                    localChatRepository?.clearCachedMediaMetadata(targetAccount)
                                    chatAppearanceRevision += 1
                                }.onFailure {
                                    Toast.makeText(context, it.message ?: "Could not clear saved media.", Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        onSyncAllChats = {
                            if (!connected) {
                                Toast.makeText(context, "Reconnect to your Aharane server to sync conversations.", Toast.LENGTH_SHORT).show()
                            } else {
                                connectionScope.launch {
                                    syncingAllChats = true
                                    var syncedCount = 0
                                    var failureCount = 0
                                    try {
                                        val conversations = repository.chats(selectedAccount)
                                        chatsByAccount[selectedAccount] =
                                            localChatRepository?.saveConversations(conversations) ?: conversations
                                        conversations.take(300).forEach { conversation ->
                                            try {
                                                refreshConversationIncrementally(conversation)
                                                syncedCount += 1
                                            } catch (_: Exception) {
                                                failureCount += 1
                                            }
                                        }
                                        Toast.makeText(
                                            context,
                                            "Synced " + syncedCount + " conversations" + if (failureCount > 0) " · " + failureCount + " unavailable" else "",
                                            Toast.LENGTH_LONG
                                        ).show()
                                    } catch (error: Exception) {
                                        Toast.makeText(context, error.message ?: "Chat synchronisation failed.", Toast.LENGTH_LONG).show()
                                    } finally {
                                        syncingAllChats = false
                                    }
                                }
                            }
                        },
                        onAppearanceChanged = {
                            chatAppearanceRevision += 1
                            chatAppearance = chatAppearanceStore.resolve(selectedAccount).toJson()
                        }
                    )
                    }
                }
            }
        }

        if (!editorOpen && activeConversation == null && !commandBuilderOpen && !engineLibraryOpen) {
            StudioBottomNavigation(
                selected = currentDestination,
                onNavigate = {
                    configurationOpen = false
                    if (it != MainDestination.MORE) morePage = "more"
                    destinationName = it.name
                }
            )
        }
    }
    }

    if (accountControlTarget != null) {
        val target = accountControlTarget!!
        val targetState = if (target == ChatAccount.PRIVATE) runtime?.privateAccount else runtime?.publicAccount
        Dialog(onDismissRequest = { if (!busy) accountControlTarget = null }) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp))
                    .background(StudioPalette.Surface).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("${target.label} WhatsApp", color = StudioPalette.Ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                Text(
                    targetState?.let(::accountStateLabel) ?: "Status not loaded",
                    color = StudioPalette.Muted,
                    fontSize = 12.5.sp
                )
                StudioActionButton("Reconnect", modifier = Modifier.fillMaxWidth(), enabled = !busy && connected, onClick = {
                    if (previewMode || !connected) {
                        Toast.makeText(context, "Connect to the live Aharane server to manage WhatsApp accounts.", Toast.LENGTH_SHORT).show()
                        return@StudioActionButton
                    }
                    connectionScope.launch {
                        busy = true
                        try {
                            repository.reconnect(target)
                            runtime = repository.runtimeSnapshot()
                            Toast.makeText(context, "${target.label} account reconnect requested.", Toast.LENGTH_SHORT).show()
                        } catch (error: Exception) {
                            Toast.makeText(context, error.message ?: "Reconnect failed.", Toast.LENGTH_LONG).show()
                        } finally { busy = false }
                    }
                })
                StudioActionButton("Repair session", modifier = Modifier.fillMaxWidth(), enabled = !busy && connected, onClick = {
                    if (previewMode || !connected) {
                        Toast.makeText(context, "Connect to the live Aharane server to manage WhatsApp accounts.", Toast.LENGTH_SHORT).show()
                        return@StudioActionButton
                    }
                    connectionScope.launch {
                        busy = true
                        try {
                            repository.repair(target)
                            runtime = repository.runtimeSnapshot()
                            Toast.makeText(context, "${target.label} session repair requested.", Toast.LENGTH_SHORT).show()
                        } catch (error: Exception) {
                            Toast.makeText(context, error.message ?: "Session repair failed.", Toast.LENGTH_LONG).show()
                        } finally { busy = false }
                    }
                })
                StudioActionButton("Restart connection", modifier = Modifier.fillMaxWidth(), enabled = !busy && connected, onClick = {
                    if (previewMode || !connected) {
                        Toast.makeText(context, "Connect to the live Aharane server to manage WhatsApp accounts.", Toast.LENGTH_SHORT).show()
                        return@StudioActionButton
                    }
                    connectionScope.launch {
                        busy = true
                        try {
                            repository.restart(target)
                            runtime = repository.runtimeSnapshot()
                            Toast.makeText(context, "${target.label} account restart requested.", Toast.LENGTH_SHORT).show()
                        } catch (error: Exception) {
                            Toast.makeText(context, error.message ?: "Restart failed.", Toast.LENGTH_LONG).show()
                        } finally { busy = false }
                    }
                })
                StudioActionButton("Stop account", modifier = Modifier.fillMaxWidth(), destructive = true, enabled = !busy && connected, onClick = {
                    if (previewMode || !connected) {
                        Toast.makeText(context, "Connect to the live Aharane server to manage WhatsApp accounts.", Toast.LENGTH_SHORT).show()
                        return@StudioActionButton
                    }
                    connectionScope.launch {
                        busy = true
                        try {
                            repository.stop(target)
                            runtime = repository.runtimeSnapshot()
                            Toast.makeText(context, "${target.label} account stopped.", Toast.LENGTH_SHORT).show()
                        } catch (error: Exception) {
                            Toast.makeText(context, error.message ?: "Could not stop account.", Toast.LENGTH_LONG).show()
                        } finally { busy = false }
                    }
                })
                StudioActionButton("Close", modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = { accountControlTarget = null })
            }
        }
    }


    if (pairingAccount != null) {
        val target = pairingAccount!!
        val currentPairState = if (target == ChatAccount.PRIVATE) runtime?.privateAccount else runtime?.publicAccount
        Dialog(
            onDismissRequest = {
                cancelPendingPairing(target)
                pairingAccount = null
                pairingCode = ""
                pairingQrValue = ""
                pairingQrRequested = false
                pairingError = ""
                pairingAttemptStarted = false
            },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            WhatsAppPairingScreen(
                modifier = Modifier.fillMaxSize(),
                accountLabel = target.label,
                method = pairingMethod,
                pairingCode = pairingCode,
                qrValue = pairingQrValue,
                loading = pairingLoading,
                connected = currentPairState?.connected == true,
                errorMessage = pairingError,
                previewMode = previewMode,
                onBack = {
                    cancelPendingPairing(target)
                    pairingAccount = null
                    pairingCode = ""
                    pairingQrValue = ""
                    pairingQrRequested = false
                    pairingError = ""
                    pairingAttemptStarted = false
                },
                onSelectMethod = { method ->
                    cancelPendingPairing(target)
                    pairingMethod = method
                    pairingCode = ""
                    pairingQrValue = ""
                    pairingQrRequested = false
                    pairingAttemptStarted = false
                    pairingError = ""
                },
                onRequestPairingCode = {
                    if (!previewMode) connectionScope.launch {
                        pairingLoading = true
                        pairingCode = ""
                        pairingError = ""
                        pairingAttemptStarted = true
                        try {
                            val code = repository.pairCode(target)
                            if (code.isBlank()) throw IllegalStateException("WhatsApp returned an empty pairing code. Try again when the connection is ready.")
                            pairingCode = code
                        } catch (error: Exception) {
                            pairingAttemptStarted = false
                            pairingError = error.message ?: "A pairing code could not be generated."
                        } finally { pairingLoading = false }
                    }
                },
                onRequestQrCode = {
                    if (!previewMode) connectionScope.launch {
                        pairingLoading = true
                        pairingError = ""
                        pairingQrValue = ""
                        pairingAttemptStarted = true
                        try {
                            repository.startPairingQr(target)
                            pairingQrRequested = true
                        } catch (error: Exception) {
                            pairingAttemptStarted = false
                            pairingError = error.message ?: "A QR code could not be requested."
                        } finally { pairingLoading = false }
                    }
                },
                onCopyCode = {
                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    clipboard.setPrimaryClip(ClipData.newPlainText("Aharane pairing code", pairingCode))
                    Toast.makeText(context, "Pairing code copied.", Toast.LENGTH_SHORT).show()
                }
            )
        }
    }

    if (fileDialogMode.isNotBlank()) {
        Dialog(onDismissRequest = {
            fileDialogMode = ""
            selectedFile = null
            pendingDeletePaths = emptyList()
            pendingMovePaths = emptyList()
        }) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp))
                    .background(StudioPalette.Surface).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(11.dp)
            ) {
                val title = when (fileDialogMode) {
                    "create-file" -> "New file"
                    "create-folder" -> "New folder"
                    "rename" -> "Rename"
                    "duplicate" -> "Duplicate"
                    "move" -> "Move"
                    else -> "Delete selected files?"
                }
                Text(title, color = StudioPalette.Ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                if (fileDialogMode != "delete") {
                    Text(
                        when (fileDialogMode) {
                            "move" -> "Enter the destination folder path. Leave empty to move to the source root."
                            else -> "Enter the new name."
                        },
                        color = StudioPalette.Muted,
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp
                    )
                    BasicTextField(
                        value = fileDialogName,
                        onValueChange = { fileDialogName = it },
                        singleLine = true,
                        textStyle = TextStyle(color = StudioPalette.Ink, fontSize = 14.sp),
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp))
                            .background(StudioPalette.Background)
                            .border(1.dp, StudioPalette.Line, RoundedCornerShape(9.dp))
                            .padding(horizontal = 11.dp, vertical = 12.dp)
                    )
                } else {
                    Text("This permanently deletes the selected files or folders from the Aharane workspace.", color = StudioPalette.Muted, fontSize = 13.sp, lineHeight = 19.sp)
                }
                if (fileDialogError.isNotBlank()) Text(fileDialogError, color = StudioPalette.Bad, fontSize = 12.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.align(Alignment.End)) {
                    StudioActionButton("Cancel", compact = true, onClick = {
                        fileDialogMode = ""
                        selectedFile = null
                        pendingDeletePaths = emptyList()
                        pendingMovePaths = emptyList()
                    })
                    StudioActionButton(
                        if (busy) "Working…" else if (fileDialogMode == "delete") "Delete" else "Save",
                        compact = true,
                        primary = true,
                        destructive = fileDialogMode == "delete",
                        enabled = !busy && (fileDialogMode == "delete" || fileDialogName.isNotBlank() || fileDialogMode == "move"),
                        onClick = ::runFileDialogAction
                    )
                }
            }
        }
    }

    if (viewOnceVideoFile != null) {
        val videoFile = viewOnceVideoFile!!
        DisposableEffect(videoFile) {
            onDispose { videoFile.delete() }
        }
        Dialog(
            onDismissRequest = {
                videoFile.delete()
                viewOnceVideoFile = null
            },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(Modifier.fillMaxSize().background(Color.Black)) {
                AndroidView(
                    factory = { viewContext ->
                        VideoView(viewContext).apply {
                            val player = this
                            setMediaController(MediaController(viewContext).also { it.setAnchorView(player) })
                            setVideoPath(videoFile.absolutePath)
                            setOnPreparedListener { it.start() }
                        }
                    },
                    modifier = Modifier.fillMaxSize()
                )
                Row(
                    Modifier.align(Alignment.TopCenter).fillMaxWidth()
                        .statusBarsPadding().padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "View-once video",
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f)
                    )
                    StudioActionButton("Close", compact = true, primary = true, onClick = {
                        videoFile.delete()
                        viewOnceVideoFile = null
                    })
                }
            }
        }
    }

    if (mediaVideoFile != null) {
        val videoFile = mediaVideoFile!!
        DisposableEffect(videoFile) {
            onDispose { videoFile.delete() }
        }
        Dialog(
            onDismissRequest = {
                mediaVideoFile = null
                mediaTitle = ""
            },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(Modifier.fillMaxSize().background(Color.Black)) {
                AndroidView(
                    factory = { viewContext ->
                        VideoView(viewContext).apply {
                            val player = this
                            setMediaController(MediaController(viewContext).also { it.setAnchorView(player) })
                            setVideoPath(videoFile.absolutePath)
                            setOnPreparedListener { it.start() }
                        }
                    },
                    modifier = Modifier.fillMaxSize()
                )
                Row(
                    Modifier.align(Alignment.TopCenter).fillMaxWidth()
                        .statusBarsPadding().padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        mediaTitle.ifBlank { "Video" },
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                        maxLines = 1
                    )
                    StudioActionButton("Close", compact = true, primary = true, onClick = {
                        mediaVideoFile = null
                        mediaTitle = ""
                    })
                }
            }
        }
    }

    if (mediaImage != null || mediaMessageError.isNotBlank()) {
        Dialog(
            onDismissRequest = { mediaImage = null; mediaTitle = ""; mediaMessageError = "" },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(Modifier.fillMaxSize().background(Color.Black)) {
                if (mediaImage != null) {
                    Image(
                        bitmap = mediaImage!!,
                        contentDescription = mediaTitle,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize().padding(top = 58.dp, bottom = 20.dp)
                    )
                }
                Row(
                    Modifier.align(Alignment.TopCenter).fillMaxWidth()
                        .statusBarsPadding().background(Color.Black.copy(alpha = 0.42f))
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        mediaTitle.ifBlank { "Photo" },
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                        maxLines = 1
                    )
                    StudioActionButton("Close", compact = true, primary = true, onClick = {
                        mediaImage = null
                        mediaTitle = ""
                        mediaMessageError = ""
                    })
                }
                if (mediaMessageError.isNotBlank()) {
                    Text(
                        mediaMessageError,
                        color = Color.White,
                        fontSize = 13.sp,
                        modifier = Modifier.align(Alignment.Center).padding(20.dp)
                    )
                }
            }
        }
    }
}

private fun mediaCacheKey(message: ChatMessage): String =
    "${message.key.account.apiValue}:${message.messageId}"

private suspend fun showImageBytes(
    bytes: ByteArray,
    title: String,
    onBitmap: (androidx.compose.ui.graphics.ImageBitmap?) -> Unit,
    onError: (String) -> Unit
) {
    val image = withContext(Dispatchers.IO) {
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }
    if (image == null) onError("This attachment is not an image. It has been downloaded, but this viewer does not display this media type yet.")
    else onBitmap(image)
}

private fun queryDisplayName(context: Context, uri: Uri): String {
    val cursor = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
    cursor?.use {
        if (it.moveToFirst()) {
            val index = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (index >= 0) return it.getString(index)
        }
    }
    return uri.lastPathSegment?.substringAfterLast('/') ?: "upload.txt"
}

private fun formatBytes(bytes: Long): String = when {
    bytes >= 1024L * 1024L * 1024L * 1024L -> String.format(Locale.ROOT, "%.1f TB", bytes / (1024.0 * 1024.0 * 1024.0 * 1024.0))
    bytes >= 1024L * 1024L * 1024L -> String.format(Locale.ROOT, "%.1f GB", bytes / (1024.0 * 1024.0 * 1024.0))
    bytes >= 1024L * 1024L -> String.format(Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024.0))
    bytes >= 1024L -> String.format(Locale.ROOT, "%.1f KB", bytes / 1024.0)
    else -> "$bytes B"
}

private fun accountStateLabel(state: ServerAccountState): String = when {
    state.connected -> "Connected"
    state.state == "rate-limited" -> "Rate limited · wait before retrying"
    state.state == "reconnect-exhausted" -> "Repair required · 3 reconnect attempts failed"
    state.registered && state.state == "reconnecting" -> "Reconnecting"
    state.registered -> "Paired · ${state.state.replace('-', ' ')}"
    state.state == "not-paired" -> "Not paired"
    else -> state.state.replace('-', ' ').replaceFirstChar { it.uppercase(Locale.ROOT) }
}

private fun accountActionLabel(state: ServerAccountState): String = when {
    state.connected -> "Manage"
    state.state == "rate-limited" -> "Try later"
    state.state == "reconnect-exhausted" || state.state == "needs-pairing" -> "Repair"
    state.registered -> "Reconnect"
    else -> "Link account"
}
