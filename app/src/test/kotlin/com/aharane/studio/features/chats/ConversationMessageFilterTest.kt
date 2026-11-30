package com.aharane.studio.features.chats

import com.aharane.studio.core.model.ChatAccount
import com.aharane.studio.core.model.ChatMessage
import com.aharane.studio.core.model.ConversationKey
import com.aharane.studio.core.model.MessageDirection
import com.aharane.studio.core.model.MessageKind
import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Calendar

class ConversationMessageFilterTest {
    private val privateKey = ConversationKey(ChatAccount.PRIVATE, "2348000000000@s.whatsapp.net")
    private val publicKey = ConversationKey(ChatAccount.PUBLIC, "2348000000000@s.whatsapp.net")
    private val startOfDay = Calendar.getInstance().apply {
        clear()
        set(2025, Calendar.MARCH, 4, 0, 0, 0)
    }.timeInMillis

    @Test
    fun selectingADateFiltersTheVisibleConversationMessages() {
        val endOfDay = localDayEndMillis(startOfDay)
        val messages = listOf(
            message("before", privateKey, startOfDay - 1L),
            message("start", privateKey, startOfDay),
            message("end", privateKey, endOfDay),
            message("after", privateKey, endOfDay + 1L)
        )

        val visible = filterConversationMessages(
            messages = messages,
            searchResults = null,
            query = "",
            selectedDayMillis = startOfDay,
            conversationKey = privateKey
        )

        assertEquals(listOf("start", "end"), visible.map { it.messageId })
    }

    @Test
    fun selectedDateAndSearchCannotLeakTheSameJidFromAnotherAccount() {
        val messages = listOf(
            message("private", privateKey, startOfDay, text = "Project update"),
            message("public", publicKey, startOfDay, text = "Project update")
        )

        val visible = filterConversationMessages(
            messages = messages,
            searchResults = null,
            query = "project",
            selectedDayMillis = startOfDay,
            conversationKey = privateKey
        )

        assertEquals(listOf("private"), visible.map { it.messageId })
    }

    @Test
    fun localDayEndUsesTheNextCalendarDayRatherThanFixedTwentyFourHours() {
        val expected = Calendar.getInstance().apply {
            timeInMillis = startOfDay
            add(Calendar.DAY_OF_YEAR, 1)
            add(Calendar.MILLISECOND, -1)
        }.timeInMillis

        assertEquals(expected, localDayEndMillis(startOfDay))
    }

    private fun message(
        id: String,
        key: ConversationKey,
        timestamp: Long,
        text: String = id
    ) = ChatMessage(
        key = key,
        messageId = id,
        direction = MessageDirection.INCOMING,
        kind = MessageKind.TEXT,
        text = text,
        timestampMillis = timestamp
    )
}
