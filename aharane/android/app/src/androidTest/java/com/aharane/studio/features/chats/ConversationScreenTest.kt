package com.aharane.studio.features.chats

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.test.junit4.createComposeRule
import android.view.KeyEvent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import com.aharane.studio.core.design.AharaneTheme
import com.aharane.studio.core.model.ChatAccount
import com.aharane.studio.core.model.ChatSummary
import com.aharane.studio.core.model.ConversationKey
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TestWatcher
import org.junit.runner.Description
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.printToString
import java.io.File
import android.graphics.Bitmap
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.text.AnnotatedString

class ConversationScreenTest {
    @get:Rule(order = 0)
    val compose = createComposeRule()

    private fun capturePoll(name: String) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val output = File(instrumentation.targetContext.getExternalFilesDir(null), "poll-diagnostics")
        output.mkdirs()
        instrumentation.uiAutomation.takeScreenshot()?.let { bitmap ->
            File(output, "$name.png").outputStream().use {
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
            }
            bitmap.recycle()
        }
        val roots = compose.onAllNodes(isRoot(), useUnmergedTree = true)
        File(output, "$name-semantics.txt").writeText(
            roots.fetchSemanticsNodes().indices.joinToString("\n\n") { roots[it].printToString() }
        )
    }

    // Capture before the Compose rule disposes the dialog window. This preserves
    // evidence for layout/IME failures rather than retrying or weakening assertions.
    @get:Rule(order = 1)
    val diagnostics = object : TestWatcher() {
        override fun failed(error: Throwable, description: Description) {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val output = File(instrumentation.targetContext.getExternalFilesDir(null), "poll-diagnostics")
            output.mkdirs()
            val prefix = description.methodName.replace(Regex("[^a-zA-Z0-9_-]"), "_")
            runCatching {
                instrumentation.uiAutomation.takeScreenshot()?.let { bitmap ->
                    File(output, "$prefix.png").outputStream().use {
                        bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
                    }
                    bitmap.recycle()
                }
            }
            runCatching {
                val roots = compose.onAllNodes(isRoot(), useUnmergedTree = true)
                val tree = roots.fetchSemanticsNodes().indices.joinToString("\n\n") {
                    roots[it].printToString()
                }
                File(output, "$prefix-semantics.txt").writeText(tree)
                android.util.Log.e("PollDiagnostics", tree)
            }
            runCatching {
                instrumentation.uiAutomation.executeShellCommand("dumpsys window windows").use { descriptor ->
                    android.os.ParcelFileDescriptor.AutoCloseInputStream(descriptor).bufferedReader().use {
                        File(output, "$prefix-windows.txt").writeText(it.readText())
                    }
                }
            }
        }
    }

    @Test
    fun aiReplyIsHiddenWhenTheServerHasNoConfiguredAiProvider() {
        val selected = testIncomingMessage()
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(selected),
                    connected = true,
                    aiReplyAvailable = false,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").performTouchInput { longClick() }
        compose.onNodeWithText("Message actions").assertIsDisplayed()
        compose.onAllNodesWithText("AI Reply").assertCountEquals(0)
    }

    @Test
    fun aiReplyUsesSelectedAndQuotedTextThenSendsOnlyAfterApproval() {
        val selected = testIncomingMessage()
        var suppliedMessage = ""
        var suppliedQuote = ""
        var suppliedTone = ""
        var suppliedInstruction = ""
        var sentText = ""
        var sentQuotedId = ""
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(selected),
                    connected = true,
                    aiReplyAvailable = true,
                    onBack = {},
                    onSend = { text, quoted ->
                        sentText = text
                        sentQuotedId = quoted?.messageId.orEmpty()
                    },
                    onGenerateAiReply = { message, quoted, tone, instruction ->
                        suppliedMessage = message
                        suppliedQuote = quoted
                        suppliedTone = tone
                        suppliedInstruction = instruction
                        "Thanks for explaining. I can do that."
                    }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").performTouchInput { longClick() }
        compose.onNodeWithText("AI Reply").performClick()
        compose.onAllNodesWithText("This is the selected incoming message.").assertCountEquals(2)
        compose.onAllNodesWithText("This is the older message being quoted.").assertCountEquals(2)
        compose.onNodeWithText("Professional").performClick()
        compose.onNodeWithTag("ai-reply-instruction").performTextInput("Keep it warm and brief.")
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
        compose.waitForIdle()
        compose.onNodeWithText("Generate reply").performScrollTo().assertIsDisplayed().performClick()
        compose.waitUntil(timeoutMillis = 5_000) {
            compose.onAllNodesWithTag("ai-reply-draft").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag("ai-reply-draft").assertTextEquals("Thanks for explaining. I can do that.")
        compose.onNodeWithText("Send reply").performScrollTo().performClick()
        compose.runOnIdle {
            assertEquals("This is the selected incoming message.", suppliedMessage)
            assertEquals("This is the older message being quoted.", suppliedQuote)
            assertEquals("Professional", suppliedTone)
            assertEquals("Keep it warm and brief.", suppliedInstruction)
            assertEquals("Thanks for explaining. I can do that.", sentText)
            assertEquals("selected-message", sentQuotedId)
        }
    }

    @Test
    fun aiReplyUsesOnlySelectedTextWhenTheQuotedMessageIsUnavailable() {
        val selected = testIncomingMessage().copy(
            replyToMessageId = "not-loaded-quoted-message",
            quotedMessageText = ""
        )
        var suppliedMessage = ""
        var suppliedQuote = "must be replaced"
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(selected),
                    connected = true,
                    aiReplyAvailable = true,
                    onBack = {},
                    onSend = { _, _ -> },
                    onGenerateAiReply = { message, quoted, _, _ ->
                        suppliedMessage = message
                        suppliedQuote = quoted
                        "I can reply based on the message you sent."
                    }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").performTouchInput { longClick() }
        compose.onNodeWithText("AI Reply").performClick()
        compose.onNodeWithText(
            "The original quoted text is unavailable. Aharane will use only the selected message and will not load chat history."
        ).assertIsDisplayed()
        compose.onNodeWithText("Generate reply").performClick()
        compose.waitUntil(timeoutMillis = 5_000) {
            compose.onAllNodesWithTag("ai-reply-draft").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag("ai-reply-draft").assertTextEquals("I can reply based on the message you sent.")
        compose.runOnIdle {
            assertEquals("This is the selected incoming message.", suppliedMessage)
            assertEquals("", suppliedQuote)
        }
    }

    @Test
    fun bubbleSwipeRightOpensReplyWithoutSendingAutomatically() {
        val selected = testIncomingMessage()
        var sends = 0
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(selected),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> sends++ }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").performTouchInput { swipeRight() }
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Cancel reply").assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, sends) }
    }

    @Test
    fun tappingBubbleDoesNotTriggerAccidentalReply() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(testIncomingMessage()),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").performClick()
        compose.onAllNodes(hasContentDescription("Cancel reply")).assertCountEquals(0)
    }

    @Test
    fun connectedComposerDeliversTextToSendCallbackAndClearsDraft() {
        val sent = mutableListOf<String>()
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    onBack = {},
                    onSend = { text, _ -> sent += text }
                )
            }
        }
        compose.onNodeWithTag("conversation-composer").performTextInput("Hello from the chat test")
        compose.waitForIdle()
        compose.onNodeWithTag("conversation-composer").assertTextEquals("Hello from the chat test")
        compose.onNodeWithTag("conversation-send").assertIsDisplayed().assertIsEnabled().performClick()
        compose.waitForIdle()
        compose.runOnIdle { assertEquals(listOf("Hello from the chat test"), sent) }
        compose.onNodeWithTag("conversation-composer").performTextInput("Second draft")
        compose.onNodeWithTag("conversation-composer").assertTextEquals("Second draft")
    }

    @Test
    fun connectedComposerOpensStickerTrayBeforeImportingASticker() {
        var stickerPickerRequests = 0
        var sentMessages = 0
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> sentMessages++ },
                    onPickSticker = { stickerPickerRequests++ }
                )
            }
        }
        compose.onNodeWithContentDescription("Open sticker tray")
            .assertIsDisplayed()
            .assertIsEnabled()
            .performClick()
        compose.onNodeWithText("Stickers").assertIsDisplayed()
        compose.onNodeWithText("Import WebP sticker").performClick()
        compose.runOnIdle {
            assertEquals(1, stickerPickerRequests)
            assertEquals(0, sentMessages)
        }
    }

    @Test
    fun activeVoiceRecordingShowsStopAndCancelControls() {
        val recording = androidx.compose.runtime.mutableStateOf(true)
        var stopped = 0
        var cancelled = 0
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    voiceRecording = recording.value,
                    onBack = {},
                    onSend = { _, _ -> },
                    onRecordVoice = {
                        stopped++
                        recording.value = false
                    },
                    onCancelVoiceRecording = {
                        cancelled++
                        recording.value = false
                    }
                )
            }
        }

        compose.onNodeWithText("Recording voice note · Tap send to finish").assertIsDisplayed()
        compose.onNodeWithContentDescription("Stop and send voice note").assertIsDisplayed().performClick()
        compose.waitForIdle()
        compose.runOnIdle {
            assertEquals(1, stopped)
            assertEquals(0, cancelled)
            assertEquals(false, recording.value)
        }
    }

    @Test
    fun cancellingVoiceRecordingDiscardsItWithoutSending() {
        val recording = androidx.compose.runtime.mutableStateOf(true)
        var sent = 0
        var cancelled = 0
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    voiceRecording = recording.value,
                    onBack = {},
                    onSend = { _, _ -> sent++ },
                    onRecordVoice = {},
                    onCancelVoiceRecording = {
                        cancelled++
                        recording.value = false
                    }
                )
            }
        }

        compose.onNodeWithContentDescription("Cancel voice note").assertIsDisplayed().performClick()
        compose.waitForIdle()
        compose.onAllNodesWithText("Recording voice note · Tap send to finish").assertCountEquals(0)
        compose.runOnIdle {
            assertEquals(1, cancelled)
            assertEquals(0, sent)
            assertEquals(false, recording.value)
        }
    }

    @Test
    fun pollCardSubmitsOnlySelectedOptionAndShowsVotes() {
        var submitted: List<String> = emptyList()
        val poll = com.aharane.studio.core.model.ChatMessage(
            key = testConversation().key,
            messageId = "poll-1",
            direction = com.aharane.studio.core.model.MessageDirection.INCOMING,
            kind = com.aharane.studio.core.model.MessageKind.POLL,
            text = "Lunch?",
            timestampMillis = 1_763_600_000_000L,
            pollOptions = listOf("Jollof rice", "Fried rice", "Pasta"),
            pollSelectableCount = 1,
            pollVoteCounts = mapOf("Jollof rice" to 3, "Fried rice" to 1, "Pasta" to 0),
            pollMyVotes = emptyList()
        )
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(poll),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> },
                    onVotePoll = { _, options -> submitted = options }
                )
            }
        }

        compose.onNodeWithText("Lunch?").assertIsDisplayed()
        compose.onNodeWithText("3").assertIsDisplayed()
        compose.onNodeWithText("Fried rice").performClick()
        compose.onNodeWithText("Vote").performClick()
        compose.runOnIdle { assertEquals(listOf("Fried rice"), submitted) }
    }

    @Test
    fun conversationOptionsOpensPollCreationForm() {
        val createdPoll = java.util.concurrent.atomic.AtomicReference<Triple<String, List<String>, Int>?>(null)
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> },
                    onCreatePoll = { question, options, count ->
                        createdPoll.set(Triple(question, options, count))
                    }
                )
            }
        }

        compose.onNodeWithContentDescription("Conversation options").performClick()
        compose.onNodeWithText("Create poll").performClick()
        compose.onNodeWithTag("poll-question").performClick().performTextInput("Lunch?")
        compose.onNodeWithTag("poll-question").assertTextEquals("Lunch?")
        compose.onNodeWithTag("poll-option-0").performClick().performTextInput("Jollof rice")
        compose.onNodeWithTag("poll-option-0").assertTextEquals("Jollof rice")
        compose.onNodeWithTag("poll-option-1").performClick().performTextInput("Pasta")
        compose.onNodeWithTag("poll-option-1").assertTextEquals("Pasta")
        // The submit button must also be usable while the last field owns the IME.
        compose.onNodeWithTag("poll-create-submit").assertIsDisplayed().assertWidthIsAtLeast(48.dp)
        capturePoll("poll-two-options-keyboard")
        // Use the final field's Done action; a system Back key can be consumed
        // by the conversation BackHandler and dismiss the poll dialog itself.
        compose.onNodeWithTag("poll-option-1").performImeAction()
        compose.waitForIdle()
        // The question must survive option edits and IME dismissal.
        compose.onNodeWithTag("poll-question").assertTextEquals("Lunch?")
        capturePoll("poll-two-options-keyboard-dismissed")
        compose.onNodeWithTag("poll-create-submit")
            .assertIsEnabled()
            .assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp)
            .assertHeightIsAtLeast(48.dp)
            .performTouchInput { click() }
        compose.waitForIdle()
        val created = createdPoll.get()
            ?: throw AssertionError("The Create poll button did not invoke its callback.")
        assertEquals("Lunch?", created.first)
        assertEquals(listOf("Jollof rice", "Pasta"), created.second)
        assertEquals(1, created.third)
    }

    @Test
    fun twelveOptionsKeepEveryFieldAndFooterReachableAndSubmitByTouch() {
        val createdPoll = java.util.concurrent.atomic.AtomicReference<Triple<String, List<String>, Int>?>(null)
        compose.setContent {
            val density = androidx.compose.ui.platform.LocalDensity.current
            androidx.compose.runtime.CompositionLocalProvider(
                androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(density.density, fontScale = 1.5f)
            ) {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = emptyList(), connected = true,
                    onBack = {}, onSend = { _, _ -> },
                    onCreatePoll = { question, options, count ->
                        createdPoll.set(Triple(question, options, count))
                    }
                )
            }
            }
        }
        compose.onNodeWithContentDescription("Conversation options").performClick()
        compose.onNodeWithText("Create poll").performClick()
        compose.onNodeWithTag("poll-create-submit").assertIsDisplayed().assertIsNotEnabled()
        compose.onNodeWithTag("poll-question").performClick().performTextInput("Choose a destination")
        compose.onNodeWithTag("poll-option-0").performClick().performTextInput("Destination 1")
        compose.onNodeWithTag("poll-option-1").performClick().performTextInput("Destination 2")
        compose.onNodeWithTag("poll-option-1").performImeAction()
        for (index in 2..11) {
            compose.onNodeWithText("Add option").performScrollTo().performClick()
            // Remove must take only its own width; it must not collapse the editable field.
            compose.onNodeWithTag("poll-option-$index").performScrollTo()
                .assertIsDisplayed().assertWidthIsAtLeast(48.dp)
                .performClick().performTextInput("Destination ${index + 1}")
            compose.onNodeWithTag("poll-create-submit").assertIsDisplayed()
            if (index < 11) compose.onNodeWithTag("poll-option-$index").performImeAction()
        }
        compose.onNodeWithTag("poll-option-11").assertTextEquals("Destination 12")
        compose.onNodeWithTag("poll-create-submit").assertIsEnabled().assertIsDisplayed()
        capturePoll("poll-twelve-options-keyboard")
        // Scroll back through the long form without hiding or moving the footer.
        compose.onNodeWithTag("poll-option-11").performImeAction()
        compose.onNodeWithTag("poll-question").performScrollTo().assertTextEquals("Choose a destination")
        compose.onNodeWithTag("poll-option-0").performScrollTo().assertTextEquals("Destination 1")
        compose.onNodeWithTag("poll-option-11").performScrollTo().assertTextEquals("Destination 12")
        capturePoll("poll-twelve-options-scrolled")
        compose.onNodeWithTag("poll-create-submit").assertIsEnabled().assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp).assertHeightIsAtLeast(48.dp)
            .performTouchInput { click() }
        compose.runOnIdle {
            val result = createdPoll.get() ?: throw AssertionError("Touch did not submit the twelve-option poll.")
            assertEquals("Choose a destination", result.first)
            assertEquals((1..12).map { "Destination $it" }, result.second)
            assertEquals(1, result.third)
        }
    }

    @Test
    fun offlineComposerQueuesTextWhenEncryptedOutboxIsAvailable() {
        val queued = mutableListOf<String>()
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = emptyList(), connected = false,
                    canQueueText = true, onBack = {}, onSend = { text, _ -> queued += text }
                )
            }
        }
        compose.onNodeWithTag("conversation-composer").performTextInput("Send when online")
        compose.onNodeWithTag("conversation-send").assertIsEnabled().assertIsDisplayed()
            .performTouchInput { click() }
        compose.runOnIdle { assertEquals(listOf("Send when online"), queued) }
        compose.onNodeWithTag("conversation-composer").assert(
            SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString(""))
        )
    }

    @Test
    fun disconnectedComposerKeepsDraftAndAllowsOfflineStickerBrowsing() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = false,
                    onBack = {},
                    onSend = { _, _ -> error("Disconnected chat must not send.") }
                )
            }
        }
        compose.onNodeWithTag("conversation-composer").performTextInput("Draft stays on this phone")
        compose.onNodeWithTag("conversation-send").assertIsNotEnabled()
        compose.onNodeWithContentDescription("Attach image, video, audio or document").assertIsNotEnabled()
        compose.onNodeWithContentDescription("Open sticker tray").assertIsEnabled().performClick()
        compose.onNodeWithText("Stickers").assertIsDisplayed()
        compose.onNodeWithText("Sign in to send stickers.").assertIsDisplayed()
        compose.onNodeWithTag("conversation-composer").assertTextEquals("Draft stays on this phone")
    }
    @Test
    fun openingLocalHistoryDoesNotClaimTheConversationIsEmpty() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = emptyList(), connected = false,
                    localHistoryLoaded = false, onBack = {}, onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("conversation-local-loading-state").assertIsDisplayed()
        compose.onAllNodesWithTag("conversation-empty-state").assertCountEquals(0)
        capturePoll("conversation-local-history-opening")
    }

    @Test
    fun storageFailureDoesNotClaimTheConversationIsEmpty() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = emptyList(), connected = false,
                    localHistoryError = "Unlock this device and retry.", onBack = {}, onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("conversation-local-error-state").assertIsDisplayed()
        compose.onNodeWithText("Unlock this device and retry.").assertIsDisplayed()
        compose.onAllNodesWithTag("conversation-empty-state").assertCountEquals(0)
        capturePoll("conversation-local-history-failed")
    }

    @Test
    fun cachedMessagesRemainVisibleWhenSyncFails() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = listOf(testIncomingMessage()), connected = false,
                    syncError = "Server unavailable.", onBack = {}, onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").assertIsDisplayed()
        compose.onNodeWithTag("conversation-sync-status").assertIsDisplayed()
        compose.onAllNodesWithTag("conversation-empty-state").assertCountEquals(0)
        capturePoll("conversation-cached-sync-failed")
    }

    @Test
    fun cachedMessagesRemainVisibleWhileSyncIsPending() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = listOf(testIncomingMessage()), connected = true,
                    syncing = true, onBack = {}, onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("message-bubble-selected-message").assertIsDisplayed()
        compose.onNodeWithText("Syncing messages…").assertIsDisplayed()
        compose.onAllNodesWithTag("conversation-empty-state").assertCountEquals(0)
        capturePoll("conversation-cached-sync-pending")
    }

    @Test
    fun firstSyncDoesNotShowAnEmptyConversationClaim() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(), messages = emptyList(), connected = true,
                    syncing = true, onBack = {}, onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("conversation-syncing-state").assertIsDisplayed()
        compose.onAllNodesWithTag("conversation-empty-state").assertCountEquals(0)
        capturePoll("conversation-first-sync-pending")
    }

    @Test
    fun changingAccountAndConversationClearsComposerReplyAndSelectionState() {
        val selected = mutableStateOf(testConversation())
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = selected.value, messages = listOf(testIncomingMessage()), connected = true,
                    onBack = {}, onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("conversation-composer").performTextInput("Private draft")
        compose.onNodeWithTag("message-bubble-selected-message").performTouchInput { swipeRight() }
        compose.onNodeWithContentDescription("Cancel reply").assertIsDisplayed()
        compose.runOnIdle {
            selected.value = selected.value.copy(
                key = ConversationKey(ChatAccount.PUBLIC, selected.value.key.jid)
            )
        }
        compose.onNodeWithTag("conversation-composer").assert(
            SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString(""))
        )
        compose.onAllNodes(hasContentDescription("Cancel reply")).assertCountEquals(0)
        compose.onAllNodesWithTag("message-bubble-selected-message").assertCountEquals(0)
        capturePoll("conversation-switched-public-account")
    }

    @Test
    fun emptyConversationShowsHelpfulEmptyStateInsteadOfBlankSurface() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("conversation-empty-state").assertIsDisplayed()
        compose.onNodeWithText("Messages from this conversation will appear here.").assertIsDisplayed()
        capturePoll("conversation-confirmed-local-empty")
    }

    @Test
    fun groupMembershipEventsRenderAsCenteredSystemMessages() {
        val conversation = testConversation().copy(
            key = com.aharane.studio.core.model.ConversationKey(
                ChatAccount.PRIVATE, "120363000000000001@g.us"
            ),
            title = "Project group",
            isGroup = true
        )
        val message = com.aharane.studio.core.model.ChatMessage(
            key = conversation.key,
            messageId = "group-left",
            direction = com.aharane.studio.core.model.MessageDirection.INCOMING,
            kind = com.aharane.studio.core.model.MessageKind.TEXT,
            text = "Quarantine Scope left the group.",
            timestampMillis = 1_765_000_000_000L,
            isSystem = true
        )
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = conversation,
                    messages = listOf(message),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }
        compose.onNodeWithTag("system-message-group-left").assertIsDisplayed()
        compose.onNodeWithText("Quarantine Scope left the group.").assertIsDisplayed()
    }

}

private fun testIncomingMessage() = com.aharane.studio.core.model.ChatMessage(
    key = testConversation().key,
    messageId = "selected-message",
    direction = com.aharane.studio.core.model.MessageDirection.INCOMING,
    kind = com.aharane.studio.core.model.MessageKind.TEXT,
    text = "This is the selected incoming message.",
    timestampMillis = 1_763_600_000_000L,
    replyToMessageId = "older-quoted-message",
    quotedMessageText = "This is the older message being quoted."
)

private fun testConversation() = ChatSummary(
    key = ConversationKey(ChatAccount.PRIVATE, "2348000000000@s.whatsapp.net"),
    title = "Test contact",
    lastMessagePreview = "",
    lastMessageAtMillis = 1_763_600_000_000L
)
