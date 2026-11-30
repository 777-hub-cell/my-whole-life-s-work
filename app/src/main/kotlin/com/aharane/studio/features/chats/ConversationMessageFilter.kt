package com.aharane.studio.features.chats

import com.aharane.studio.core.model.ChatMessage
import com.aharane.studio.core.model.ConversationKey
import java.util.Calendar

/**
 * Returns the messages visible for a conversation search without leaking messages
 * from another account/JID. Date bounds are calculated in the device's local
 * calendar so daylight-saving transitions do not truncate or extend a selected day.
 */
internal fun filterConversationMessages(
    messages: List<ChatMessage>,
    searchResults: List<ChatMessage>?,
    query: String,
    selectedDayMillis: Long?,
    conversationKey: ConversationKey
): List<ChatMessage> {
    val normalizedQuery = query.trim()
    val source = if ((normalizedQuery.isNotBlank() || selectedDayMillis != null) && searchResults != null) {
        searchResults
    } else {
        messages
    }
    val dayEndMillis = selectedDayMillis?.let(::localDayEndMillis)

    return source.filter { message ->
        message.key == conversationKey &&
            (normalizedQuery.isBlank() || searchResults != null ||
                message.text.contains(normalizedQuery, ignoreCase = true) ||
                message.senderName?.contains(normalizedQuery, ignoreCase = true) == true ||
                message.mediaFileName?.contains(normalizedQuery, ignoreCase = true) == true) &&
            (selectedDayMillis == null ||
                (dayEndMillis != null && message.timestampMillis in selectedDayMillis..dayEndMillis))
    }
}

/** End of the local calendar day that begins at [startOfDayMillis], inclusive. */
internal fun localDayEndMillis(startOfDayMillis: Long): Long =
    Calendar.getInstance().apply {
        timeInMillis = startOfDayMillis
        add(Calendar.DAY_OF_YEAR, 1)
        add(Calendar.MILLISECOND, -1)
    }.timeInMillis
