// The isolated harness replaces only the transport factory. Production never imports this module.
import { registerHooks } from 'node:module'
registerHooks({
  resolve(specifier, context, resolve) {
    if (specifier === '@itsliaaa/baileys' && context.parentURL === new URL('../src/index.js', import.meta.url).href) {
      return { url: new URL('./fixture-transport.mjs', import.meta.url).href, shortCircuit: true }
    }
    return resolve(specifier, context)
  }
})
