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
        if (error instanceof InputError) {
          await context.reply('Cannot run ' + metadata.name + ': ' + error.message + '\nUsage: ' + context.prefix + metadata.usage)
          return
        }
        // Outbound-service problems (not configured, unreachable, not found) are honest replies, not crashes.
        if (error?.name === 'ServiceError') {
          await context.reply('Cannot run ' + metadata.name + ': ' + error.message)
          return
        }
        throw error
      }
      // A command that already sent its own media returns null and sends nothing more.
      if (output === null) return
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

/** The outbound-service capabilities injected by the server. Missing services are reported, never faked. */
export function useServices(context) {
  if (!context?.services) throw Object.assign(new Error('This command needs server services that are not available here.'), { name: 'ServiceError' })
  return context.services
}
export function useImageSender(context) {
  if (typeof context?.sendImage !== 'function') throw Object.assign(new Error('Sending images is not available here.'), { name: 'ServiceError' })
  return context.sendImage
}
