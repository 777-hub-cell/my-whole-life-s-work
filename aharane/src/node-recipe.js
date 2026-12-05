import { CAPABILITY_CATALOG } from './whatsapp-capabilities.js'

/**
 * No-code "recipe" nodes. A recipe is an ordered list of capability calls with {{templates}} and optional
 * conditions. It is compiled to ordinary sandbox JavaScript, so a recipe node runs through exactly the
 * same permission-checked path as hand-written code (and can be converted to code and edited).
 */
const STEP_ID = /^[a-z][a-zA-Z0-9_]{0,23}$/
const OPS = new Set(['eq', 'ne', 'gt', 'lt', 'contains', 'truthy', 'falsy'])
const MAX_STEPS = 20
const CATALOG = new Map(CAPABILITY_CATALOG.map(item => [item.id, item]))
const RESERVED = new Set(['inputs', 'config', 'event'])

export function recipePermissions(recipe) {
  const needed = new Set()
  for (const step of recipe?.steps || []) {
    const capability = CATALOG.get(step?.capability)
    if (capability) needed.add(capability.permission)
  }
  return [...needed].sort()
}

export function validateRecipe(recipe, manifest) {
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) throw new Error('A recipe must be an object.')
  const steps = recipe.steps
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) throw new Error('A recipe needs 1–' + MAX_STEPS + ' steps.')
  const seen = new Set()
  for (const step of steps) {
    if (!step || typeof step !== 'object' || Array.isArray(step)) throw new Error('Invalid recipe step.')
    if (!STEP_ID.test(String(step.id)) || RESERVED.has(step.id) || seen.has(step.id)) throw new Error('Recipe step IDs must be unique, start with a lowercase letter and not be inputs/config/event.')
    seen.add(step.id)
    if (step.set !== undefined) {
      if (!step.set || typeof step.set !== 'object' || Array.isArray(step.set)) throw new Error('A "set" step needs an object of values.')
    } else if (!CATALOG.has(step.capability)) throw new Error('Recipe step "' + step.id + '" uses an unknown capability.')
    if (step.args !== undefined && (typeof step.args !== 'object' || step.args === null || Array.isArray(step.args))) throw new Error('Recipe step arguments must be an object.')
    if (step.onError !== undefined && !['stop', 'continue'].includes(step.onError)) throw new Error('Recipe step onError must be stop or continue.')
    if (step.when !== undefined) {
      const when = step.when
      if (!when || typeof when !== 'object' || !OPS.has(when.op) || typeof when.left !== 'string') throw new Error('Recipe step "' + step.id + '" has an invalid condition.')
    }
  }
  if (!recipe.outputs || typeof recipe.outputs !== 'object' || Array.isArray(recipe.outputs)) throw new Error('A recipe needs an outputs mapping.')
  if (manifest) {
    const outputIds = new Set(manifest.outputs.map(port => port.id))
    for (const id of Object.keys(recipe.outputs)) if (!outputIds.has(id)) throw new Error('Recipe output "' + id + '" is not a declared output port.')
    for (const id of outputIds) if (!(id in recipe.outputs)) throw new Error('Declared output "' + id + '" has no recipe mapping.')
    const missing = recipePermissions(recipe).filter(permission => !manifest.permissions.includes(permission))
    if (missing.length) throw new Error('The recipe needs permission(s) the manifest does not request: ' + missing.join(', ') + '.')
  }
  return true
}

const INTERPRETER = `
const scope = { inputs, config: context.config || {}, event: context.event || {} }
const read = path => String(path).split('.').reduce((value, key) => (value == null || key === '__proto__' || key === 'constructor' || key === 'prototype') ? undefined : value[key], scope)
const show = value => value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const fill = value => {
  if (typeof value === 'string') {
    const whole = value.match(/^\\{\\{\\s*([^{}]+?)\\s*\\}\\}$/)
    return whole ? read(whole[1]) : value.replace(/\\{\\{\\s*([^{}]+?)\\s*\\}\\}/g, (_all, path) => show(read(path)))
  }
  if (Array.isArray(value)) return value.map(fill)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item)]))
  return value
}
const holds = when => {
  const left = fill(when.left), right = fill(when.right)
  switch (when.op) {
    case 'eq': return left == right
    case 'ne': return left != right
    case 'gt': return Number(left) > Number(right)
    case 'lt': return Number(left) < Number(right)
    case 'contains': return show(left).includes(show(right))
    case 'truthy': return Boolean(left)
    default: return !left
  }
}
for (const step of RECIPE.steps) {
  if (step.when && !holds(step.when)) { scope[step.id] = { skipped: true }; continue }
  try {
    scope[step.id] = step.set !== undefined ? fill(step.set) : await context.call(step.capability, fill(step.args || {}))
  } catch (error) {
    if (step.onError !== 'continue') throw error
    scope[step.id] = { error: String(error && error.message || error) }
  }
}
return fill(RECIPE.outputs)
`

/** Source for a recipe node. The recipe JSON is embedded verbatim so it can be recovered and re-edited. */
export function compileRecipe(recipe, manifest) {
  validateRecipe(recipe, manifest)
  const indent = text => text.split('\n').map(line => line ? '  ' + line : line).join('\n')
  return '// Generated from a no-code recipe. Edit the recipe in Node Studio, or convert this node to code.\n' +
    'export async function ' + (manifest?.entryPoint === 'execute' ? 'execute' : 'run') + '(inputs, context) {\n' +
    '  const RECIPE = ' + indent(JSON.stringify(recipe, null, 2)).trimStart() + '\n' +
    indent(INTERPRETER) + '}\n'
}
