package com.aharane.studio.features.chats

import androidx.compose.ui.test.printToString
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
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
import androidx.compose.ui.semantics.SemanticsProperties
import com.aharane.studio.core.design.AharaneTheme
import com.aharane.studio.core.model.ChatAccount
import com.aharane.studio.core.model.ChatSummary
import com.aharane.studio.core.model.ConversationKey
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class ConversationScreenTest {
    @get:Rule
    val compose = createComposeRule()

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
    fun longPressShowsWhatsAppStyleQuickReactionsAndReplyAction() {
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

        compose.onNodeWithTag("message-bubble-selected-message")
            .performTouchInput { longClick() }
        compose.onNodeWithTag("message-reaction-tray").assertIsDisplayed()
        compose.onNodeWithContentDescription("React with 👍").assertIsDisplayed()
        compose.onNodeWithContentDescription("React with ❤️").assertIsDisplayed()
        compose.onNodeWithText("Reply").assertIsDisplayed()
    }

    @Test
    fun choosingQuickReactionSendsEmojiAndClosesActionMenu() {
        var reactedMessageId = ""
        var selectedEmoji = "not-called"
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(testIncomingMessage()),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> },
                    onReactMessage = { message, emoji ->
                        reactedMessageId = message.messageId
                        selectedEmoji = emoji
                    }
                )
            }
        }

        compose.onNodeWithTag("message-bubble-selected-message")
            .performTouchInput { longClick() }
        compose.onNodeWithContentDescription("React with ❤️").performClick()
        compose.waitForIdle()

        compose.runOnIdle {
            assertEquals("selected-message", reactedMessageId)
            assertEquals("❤️", selectedEmoji)
        }
        compose.onAllNodesWithTag("message-reaction-tray").assertCountEquals(0)
    }

    @Test
    fun messageActionReplyOpensQuotedComposerPreviewWithoutSending() {
        var sends = 0
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(testIncomingMessage()),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> sends++ }
                )
            }
        }

        compose.onNodeWithTag("message-bubble-selected-message")
            .performTouchInput { longClick() }
        compose.onNodeWithText("Reply").performClick()
        compose.waitForIdle()

        compose.onNodeWithContentDescription("Cancel reply").assertIsDisplayed()
        compose.onNodeWithTag("reply-preview-text")
            .assertTextEquals("This is the selected incoming message.")
        compose.runOnIdle { assertEquals(0, sends) }
    }

    @Test
    fun reactionChipsAppearBelowMessageAndTappingOwnReactionRemovesIt() {
        val selected = testIncomingMessage().copy(
            replyToMessageId = null,
            quotedMessageText = null,
            reactions = listOf(
                """{"actor":"You","emoji":"❤️"}""",
                """{"actor":"Amina","emoji":"❤️"}"""
            )
        )
        var submittedReaction = "not-called"
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(selected),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> },
                    onReactMessage = { _, emoji -> submittedReaction = emoji }
                )
            }
        }

        compose.onNodeWithTag("message-reaction-chip-selected-message-0")
            .assertIsDisplayed()
            .assert(hasContentDescription("Remove your ❤️ reaction"))
            .performClick()
        compose.runOnIdle { assertEquals("", submittedReaction) }
    }

    @Test
    fun tappingQuotedMessagePreviewNavigatesToOriginalMessage() {
        val original = testIncomingMessage().copy(
            messageId = "older-quoted-message",
            text = "This is the older message being quoted.",
            replyToMessageId = null,
            quotedMessageText = null
        )
        val reply = testIncomingMessage().copy(messageId = "reply-message")
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(original, reply),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.onNodeWithTag("message-quoted-preview-reply-message").assertIsDisplayed().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("message-bubble-older-quoted-message").assertIsDisplayed()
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
    fun connectedComposerImeSendSubmitsDraftAndClearsIt() {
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

        compose.onNodeWithTag("conversation-composer").performTextInput("Send from keyboard")
        compose.onNodeWithTag("conversation-composer").performImeAction()
        compose.waitForIdle()
        compose.runOnIdle { assertEquals(listOf("Send from keyboard"), sent) }
        assertEquals(
            "",
            compose.onNodeWithTag("conversation-composer").fetchSemanticsNode()
                .config[SemanticsProperties.EditableText].text
        )
    }

    @Test
    fun scrollingUpShowsJumpToLatestAndSelectingItReturnsToNewestMessage() {
        val conversation = testConversation()
        val history = List(32) { index ->
            testIncomingMessage().copy(
                messageId = "scroll-message-$index",
                key = conversation.key,
                text = "History message $index",
                timestampMillis = 1_763_600_000_000L + index * 60_000L,
                replyToMessageId = null,
                quotedMessageText = null
            )
        }
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = conversation,
                    messages = history,
                    connected = true,
                    hasOlderMessages = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.waitForIdle()
        compose.onAllNodesWithTag("conversation-jump-to-latest").assertCountEquals(0)
        compose.onNodeWithTag("conversation-messages").performScrollToIndex(0)
        compose.waitForIdle()
        compose.onNodeWithTag("conversation-jump-to-latest").assertIsDisplayed().performClick()
        compose.waitForIdle()
        compose.onAllNodesWithTag("conversation-jump-to-latest").assertCountEquals(0)
    }

    @Test
    fun groupReplyPreviewShowsTheActualSenderInsteadOfTheGroupTitle() {
        val conversation = testConversation().copy(
            key = ConversationKey(ChatAccount.PRIVATE, "120363000000000001@g.us"),
            title = "Project group",
            isGroup = true
        )
        val message = testIncomingMessage().copy(
            key = conversation.key,
            senderName = "Amina"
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

        compose.onNodeWithTag("message-bubble-selected-message")
            .performTouchInput { swipeRight() }
        compose.onNodeWithTag("reply-preview-author").assertTextEquals("Amina")
        compose.onNodeWithTag("reply-preview-text").assertTextEquals("This is the selected incoming message.")
    }

    @Test
    fun incomingMessagesArrivingWhileReadingHistoryAreCountedOnJumpControl() {
        val conversation = testConversation()
        val history = List(12) { index ->
            testIncomingMessage().copy(
                messageId = "count-history-$index",
                key = conversation.key,
                text = "History message $index",
                timestampMillis = 1_763_600_000_000L + index * 60_000L,
                replyToMessageId = null,
                quotedMessageText = null
            )
        }
        val activeMessages = androidx.compose.runtime.mutableStateOf(history)
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = conversation,
                    messages = activeMessages.value,
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.waitForIdle()
        compose.onNodeWithTag("conversation-messages").performScrollToIndex(0)
        compose.waitForIdle()
        compose.runOnIdle {
            activeMessages.value = history + listOf(
                history.last().copy(
                    messageId = "count-new-1",
                    text = "First new message",
                    timestampMillis = history.last().timestampMillis + 60_000L
                ),
                history.last().copy(
                    messageId = "count-new-2",
                    text = "Second new message",
                    timestampMillis = history.last().timestampMillis + 120_000L
                )
            )
        }
        compose.waitForIdle()
        compose.onNodeWithTag("conversation-jump-to-latest").assertIsDisplayed()
        compose.onNodeWithText("2 new").assertIsDisplayed()
        compose.onNodeWithTag("conversation-jump-to-latest").performClick()
        compose.waitForIdle()
        compose.onAllNodesWithTag("conversation-jump-to-latest").assertCountEquals(0)
    }

    @Test
    fun groupedGroupMessagesShowSenderIdentityOnlyOnTheFirstBubble() {
        val conversation = testConversation().copy(
            key = ConversationKey(ChatAccount.PRIVATE, "120363000000000001@g.us"),
            title = "Project group",
            isGroup = true
        )
        val first = testIncomingMessage().copy(
            key = conversation.key,
            messageId = "group-first",
            senderName = "Amina",
            timestampMillis = 1_763_600_000_000L
        )
        val second = first.copy(
            messageId = "group-second",
            text = "The follow-up message",
            timestampMillis = first.timestampMillis + 30_000L
        )
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = conversation,
                    messages = listOf(first, second),
                    connected = true,
                    appearance = ChatAppearance(
                        showAvatars = true,
                        showSenderLabels = true,
                        groupMessages = true
                    ),
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.onNodeWithTag("conversation-messages").performScrollToIndex(0)
        compose.waitForIdle()
        compose.onNodeWithTag("message-sender-avatar-group-first", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("message-sender-label-group-first", useUnmergedTree = true).assertIsDisplayed()
        compose.onAllNodesWithTag("message-sender-avatar-group-second", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("message-sender-label-group-second", useUnmergedTree = true).assertCountEquals(0)
        compose.onNodeWithTag("message-bubble-group-second").assertIsDisplayed()
    }

    @Test
    fun groupMessageAfterSystemEventShowsSenderIdentityAgain() {
        val conversation = testConversation().copy(
            key = ConversationKey(ChatAccount.PRIVATE, "120363000000000001@g.us"),
            title = "Project group",
            isGroup = true
        )
        val first = testIncomingMessage().copy(
            key = conversation.key,
            messageId = "before-system-event",
            senderName = "Amina",
            timestampMillis = 1_763_600_000_000L
        )
        val systemEvent = first.copy(
            messageId = "system-event",
            text = "A group member joined",
            timestampMillis = first.timestampMillis + 15_000L,
            isSystem = true
        )
        val afterEvent = first.copy(
            messageId = "after-system-event",
            text = "Amina's next message",
            timestampMillis = first.timestampMillis + 30_000L
        )
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = conversation,
                    messages = listOf(first, systemEvent, afterEvent),
                    connected = true,
                    appearance = ChatAppearance(
                        showAvatars = true,
                        showSenderLabels = true,
                        groupMessages = true
                    ),
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.onNodeWithTag("conversation-messages").performScrollToIndex(2)
        compose.waitForIdle()
        compose.onNodeWithTag("message-sender-avatar-after-system-event", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("message-sender-label-after-system-event", useUnmergedTree = true)
            .assertIsDisplayed()
            .assertTextEquals("Amina")
    }

    @Test
    fun groupMessagesWithoutSenderMetadataAreNotCollapsedTogether() {
        val conversation = testConversation().copy(
            key = ConversationKey(ChatAccount.PRIVATE, "120363000000000001@g.us"),
            title = "Project group",
            isGroup = true
        )
        val first = testIncomingMessage().copy(
            key = conversation.key,
            messageId = "unknown-sender-first",
            senderName = null,
            timestampMillis = 1_763_600_000_000L
        )
        val second = first.copy(
            messageId = "unknown-sender-second",
            text = "A second message without sender metadata",
            timestampMillis = first.timestampMillis + 30_000L
        )
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = conversation,
                    messages = listOf(first, second),
                    connected = true,
                    appearance = ChatAppearance(
                        showAvatars = true,
                        showSenderLabels = true,
                        groupMessages = true
                    ),
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.onNodeWithTag("message-sender-avatar-unknown-sender-first").assertIsDisplayed()
        compose.onNodeWithTag("message-sender-avatar-unknown-sender-second").assertIsDisplayed()
    }

    @Test
    fun outgoingBubbleExposesItsKnownDeliveryStatusAndTimestamp() {
        val outgoing = testIncomingMessage().copy(
            direction = com.aharane.studio.core.model.MessageDirection.OUTGOING,
            status = com.aharane.studio.core.model.MessageStatus.READ
        )
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = listOf(outgoing),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.onNodeWithTag("message-time-selected-message", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("message-status-selected-message", useUnmergedTree = true)
            .assertIsDisplayed()
            .assertTextEquals("✓✓")
    }

    @Test
    fun conversationDraftAndReplyTargetDoNotLeakAcrossAccountsWithTheSameJid() {
        val privateConversation = testConversation()
        val publicConversation = privateConversation.copy(
            key = ConversationKey(ChatAccount.PUBLIC, privateConversation.key.jid)
        )
        val activeConversation = androidx.compose.runtime.mutableStateOf(privateConversation)
        val incoming = testIncomingMessage()

        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = activeConversation.value,
                    messages = if (activeConversation.value.key.account == ChatAccount.PRIVATE) {
                        listOf(incoming)
                    } else {
                        emptyList()
                    },
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> }
                )
            }
        }

        compose.onNodeWithTag("conversation-composer").performTextInput("Private account draft")
        compose.onNodeWithTag("message-bubble-selected-message").performTouchInput { swipeRight() }
        compose.onNodeWithContentDescription("Cancel reply").assertIsDisplayed()

        compose.runOnIdle { activeConversation.value = publicConversation }
        compose.waitForIdle()

        assertEquals(
            "",
            compose.onNodeWithTag("conversation-composer").fetchSemanticsNode()
                .config[SemanticsProperties.EditableText].text
        )
        compose.onAllNodes(hasContentDescription("Cancel reply")).assertCountEquals(0)
    }

    @Test
    fun openingAttachmentPickerClosesStickerTrayBeforeCallingHost() {
        var attachmentRequests = 0
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                ConversationScreen(
                    conversation = testConversation(),
                    messages = emptyList(),
                    connected = true,
                    onBack = {},
                    onSend = { _, _ -> },
                    onAttach = { attachmentRequests++ }
                )
            }
        }

        compose.onNodeWithContentDescription("Open sticker tray").performClick()
        compose.onNodeWithText("Stickers").assertIsDisplayed()
        compose.onNodeWithContentDescription("Attach image, video, audio or document")
            .assertIsDisplayed()
            .performClick()
        compose.waitForIdle()
        compose.onAllNodesWithText("Stickers").assertCountEquals(0)
        compose.runOnIdle { assertEquals(1, attachmentRequests) }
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
        // Use the final field's Done action; a system Back key can be consumed
        // by the conversation BackHandler and dismiss the poll dialog itself.
        compose.onNodeWithTag("poll-option-1").performImeAction()
        compose.waitForIdle()
        // The question must survive option edits and IME dismissal.
        compose.onNodeWithTag("poll-question").assertTextEquals("Lunch?")
        val submit = compose.onNodeWithTag("poll-create-submit")
        try {
            submit.assertIsEnabled().assertIsDisplayed().performClick()
        } catch (failure: AssertionError) {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val bounds = runCatching { submit.fetchSemanticsNode().boundsInWindow.toString() }.getOrDefault("unavailable")
            android.util.Log.e("AharanePoll", "Submit bounds in window: $bounds")
            android.util.Log.e("AharanePoll", compose.onRoot(useUnmergedTree = true).printToString())
            val screenshot = instrumentation.uiAutomation.takeScreenshot()
            if (screenshot != null) {
                val directory = instrumentation.targetContext.getExternalFilesDir(null)
                if (directory != null) {
                    java.io.File(directory, "poll-failure.png").outputStream().use {
                        screenshot.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it)
                    }
                }
                screenshot.recycle()
            }
            throw failure
        }
        compose.waitForIdle()
        val created = createdPoll.get()
            ?: throw AssertionError("The Create poll button did not invoke its callback.")
        assertEquals("Lunch?", created.first)
        assertEquals(listOf("Jollof rice", "Pasta"), created.second)
        assertEquals(1, created.third)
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
    fun compactConversationHeaderKeepsTheConnectedStatusVisible() {
        compose.setContent {
            AharaneTheme(themeMode = "light") {
                Box(Modifier.width(360.dp).height(720.dp)) {
                    ConversationScreen(
                        conversation = testConversation().copy(title = "A longer contact name"),
                        messages = emptyList(),
                        connected = true,
                        onBack = {},
                        onSend = { _, _ -> }
                    )
                }
            }
        }

        compose.onNodeWithTag("conversation-session-status")
            .assertIsDisplayed()
            .assertTextEquals("Connected")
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
        compose.onNodeWithTag("conversation-session-status").assertIsDisplayed()
        compose.onNodeWithText("Connected").assertIsDisplayed()
        compose.onNodeWithText("Messages from this conversation will appear here.").assertIsDisplayed()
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
