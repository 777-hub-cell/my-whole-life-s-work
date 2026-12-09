import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXPECTED_BAILEYS_VERSION = '0.5.6'

const ORIGINAL_BLOCK = `if (unavailableType === 'bot_unavailable_fanout' ||
                            unavailableType === 'hosted_unavailable_fanout' ||
                            unavailableType === 'view_once_unavailable_fanout') {
                            logger.debug({ msgId: msg.key.id, unavailableType }, 'skipping placeholder resend for excluded unavailable type');
                            acked = true;
                            return sendMessageAck(node);
                        }`

const PATCHED_BLOCK = `const consentedViewOnceResend = unavailableType === 'view_once_unavailable_fanout' &&
                            config.allowViewOncePlaceholderResend === true;
                        if (consentedViewOnceResend) {
                            // Keep the View Once identity through the phone resend response.
                            msg.key.isViewOnce = true;
                        }
                        if (unavailableType === 'bot_unavailable_fanout' ||
                            unavailableType === 'hosted_unavailable_fanout' ||
                            (unavailableType === 'view_once_unavailable_fanout' && !consentedViewOnceResend)) {
                            logger.debug({ msgId: msg.key.id, unavailableType }, 'skipping placeholder resend for excluded unavailable type');
                            acked = true;
                            return sendMessageAck(node);
                        }`

export function patchBaileysReceiveSource(source) {
  if (source.includes(PATCHED_BLOCK)) return source
  const matches = source.split(ORIGINAL_BLOCK).length - 1
  if (matches !== 1) {
    throw new Error(`Unsupported @itsliaaa/baileys 0.5.6 receive-handler layout (expected one target block, found ${matches}).`)
  }
  return source.replace(ORIGINAL_BLOCK, PATCHED_BLOCK)
}

async function main() {
  const packagePath = join(ROOT, 'node_modules', '@itsliaaa', 'baileys', 'package.json')
  const sourcePath = join(ROOT, 'node_modules', '@itsliaaa', 'baileys', 'lib', 'Socket', 'messages-recv.js')
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8'))
  if (packageJson.version !== EXPECTED_BAILEYS_VERSION) {
    throw new Error(`Aharane's consented View Once patch expects @itsliaaa/baileys ${EXPECTED_BAILEYS_VERSION}; found ${packageJson.version || 'unknown'}.`)
  }
  const source = await readFile(sourcePath, 'utf8')
  const patched = patchBaileysReceiveSource(source)
  if (patched !== source) {
    await writeFile(sourcePath, patched, 'utf8')
    process.stdout.write('Applied Aharane consented View Once resend patch to Baileys 0.5.6.\\n')
  } else {
    process.stdout.write('Aharane consented View Once resend patch is already present.\\n')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
