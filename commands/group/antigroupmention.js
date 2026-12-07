import { createGroupToggleCommand } from './_toggle.js'

export default createGroupToggleCommand({
  name: 'antigroupmention',
  setting: 'antiGroupMention',
  label: 'Anti-group-mention',
  description: 'Delete @everyone, @all and group-wide mentions from non-admin members.',
})
