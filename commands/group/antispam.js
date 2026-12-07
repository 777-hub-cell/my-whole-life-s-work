import { createGroupToggleCommand } from './_toggle.js'

export default createGroupToggleCommand({
  name: 'antispam',
  setting: 'antiSpam',
  label: 'Anti-spam',
  description: 'Delete rapid or repeatedly duplicated messages from non-admin members.',
})
