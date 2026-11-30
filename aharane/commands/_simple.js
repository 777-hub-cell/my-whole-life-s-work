/** Input problems that are the sender's to fix. Anything else is a real fault and propagates. */
export class InputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'InputError'
  }
}
export function simpleCommand(definition) {
  const { execute, ...metadata } = definition
  return {
    allowGroups: true,
    ...metadata,
    async run(context) {
      let output
      try {
        output = await execute(String(context.rawArgs || '').trim(), context)
      } catch (error) {
        if (!(error instanceof InputError)) throw error
        await context.reply('Cannot run ' + metadata.name + ': ' + error.message + '\nUsage: ' + context.prefix + metadata.usage)
        return
      }
      if (typeof output !== 'string' || !output || output.length > 4000) throw new Error(metadata.name + ' produced no valid reply.')
      await context.reply(output)
    },
  }
}
export function limitedText(value, max) {
  if (!value) throw new InputError('Provide some text.')
  if ([...value].length > max) throw new InputError('Keep it to ' + max + ' characters or fewer.')
  return value
}
