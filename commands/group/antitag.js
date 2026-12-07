import { createGroupToggleCommand } from './_toggle.js'

export default createGroupToggleCommand({
  name: 'antitag',
  setting: 'antiTag',
  label: 'Anti-tag',
  description: 'Delete messages that tag members when Tilly is a group admin.',
})
