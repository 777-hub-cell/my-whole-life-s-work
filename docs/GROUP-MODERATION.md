# Group moderation

Tilly includes optional, per-group moderation controls. All controls are off by default and can be enabled or disabled separately by a WhatsApp group admin or the installation's configured Public Owner.

## Commands

| Command | Purpose |
| --- | --- |
| `!antilink on|off` | Remove messages containing a URL or recognised web address |
| `!antispam on|off` | Remove rapid bursts or repeated messages |
| `!antitag on|off` | Remove messages that explicitly mention group members |
| `!antigroupmention on|off` | Remove group-wide mentions such as `@everyone` or `@all` |

Each toggle can also be run without `on` or `off` to display its current state. Settings are stored independently for each group in the installation's `groups.json` data file.

## Permission checks

- Commands that change settings are restricted to WhatsApp group admins or the configured Public Owner.
- Ordinary group members are not moderated when WhatsApp identifies them as a group admin.
- Tilly must itself be a group admin before it attempts to delete a message.
- If the member list cannot be checked, Tilly does not attempt a deletion. If Tilly lacks the required group permission, the message is left in place.
- Messages sent by Tilly itself and messages in direct chats are not subject to group moderation.

## Detection and resource limits

Anti-spam checks use a short-lived in-memory window. A sender is flagged for at least eight messages within ten seconds, or at least three identical messages within twenty seconds. The tracked sender window is bounded to 4,096 entries and is not persisted as message history.

Anti-link checks recognise common URL forms, including `https://`, `www.` and common web domains. Anti-tag checks use WhatsApp's mention metadata; group-wide mention checks use WhatsApp group-mention metadata and common text forms.

The moderation settings store holds only the group's toggle values alongside existing rules and warning counts. Moderation logs record the reason for a deletion without recording the group JID or participant phone number.
