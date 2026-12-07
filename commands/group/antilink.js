import { createGroupToggleCommand } from './_toggle.js'

export default createGroupToggleCommand({
  name: 'antilink',
  setting: 'antiLink',
  label: 'Anti-link',
  description: 'Delete links posted by non-admin members when Tilly is a group admin.',
})
