import { execFile } from 'node:child_process'
import { extname, resolve, join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { scrypt } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import pino from 'pino'
import { createWhatsAppHttpsAgent, resolveWhatsAppConnectTimeoutMs } from '../lib/whatsapp/whatsapp-connection-settings.js'

// Process-wide constants derived from the environment. Nothing here depends on
// runtime state, so any module may import it.
export const APP_NAME = 'Aharane'
export const PROCESS_STARTED_AT = Date.now()
export const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const HOST = process.env.AHARANE_HOST || '127.0.0.1'
export const PORT = Number(process.env.AHARANE_PORT || 8790)
export const DATA_DIR = resolve(process.env.AHARANE_DATA_DIR || '/var/lib/aharane')
// The existing auth directory remains the public session so upgrades do not
// require moving or re-pairing the current linked device.
export const AUTH_DIR = join(DATA_DIR, 'whatsapp-auth')
export const PRIVATE_AUTH_DIR = join(DATA_DIR, 'whatsapp-auth-private')
export const OWNER_CONFIG_FILE = join(DATA_DIR, 'owner-config.json')
export const ADMIN_AUTH_FILE = join(DATA_DIR, 'admin-auth.json')
export const ADMIN_SETUP_CODE_FILE = join(DATA_DIR, 'admin-setup-code')
export const ADMIN_TOKEN = String(process.env.AHARANE_ADMIN_TOKEN || '')
export const WHATSAPP_CONNECT_TIMEOUT_MS = resolveWhatsAppConnectTimeoutMs(process.env.AHARANE_WHATSAPP_CONNECT_TIMEOUT_MS)
export const WHATSAPP_HTTPS_AGENT = createWhatsAppHttpsAgent()
export const LEGACY_PRIVATE_OWNER_NUMBER = String(process.env.AHARANE_PRIVATE_OWNER_NUMBER || '')
export const LEGACY_PUBLIC_OWNER_NUMBER = String(process.env.AHARANE_PUBLIC_OWNER_NUMBER || process.env.AHARANE_OWNER_NUMBER || '')
export const LEGACY_PUBLIC_BOT_NUMBER = String(process.env.AHARANE_PUBLIC_BOT_NUMBER || '')
export const APP_BASE = resolve(process.env.AHARANE_APP_BASE || '/opt/aharane')
export const CURRENT_RELEASE = join(APP_BASE, 'current')
export const RELEASES_DIR = join(APP_BASE, 'releases')
export const UPDATE_DIR = join(DATA_DIR, 'updates')
export const DEPLOY_LOCK_DIR = join(DATA_DIR, 'deploy-lock')
export const UPLOADS_DIR = join(UPDATE_DIR, 'uploads')
export const UPDATE_STATE_FILE = join(UPDATE_DIR, 'state.json')
export const MANUAL_EDIT_STATE_FILE = join(UPDATE_DIR, 'manual-edit-state.json')
export const UPDATE_CHUNK_BYTES = 1024 * 1024
export const MAX_SOURCE_FILE_BYTES = 512 * 1024
export const SOURCE_DIRS = new Set(['src', 'public', 'scripts', 'test', 'examples', 'commands', 'private-commands', 'plugins', 'lib', 'control-centre', 'docs', 'dev', 'e2e'])
export const SOURCE_ASSET_EXTENSIONS = new Set(['.woff2','.png'])
export const isSourceAsset = path => String(path).startsWith('control-centre/') && SOURCE_ASSET_EXTENSIONS.has(extname(path).toLowerCase())
export const SOURCE_ROOT_FILES = new Set(['README.md', 'CHANGELOG.md', 'UPDATE-PACKAGE.md', 'LICENSE', 'AGENTS.md', 'package.json', 'package-lock.json', 'playwright.config.mjs'])
export const SOURCE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.json', '.md', '.html', '.css', '.txt', '.yml', '.yaml', '.svg', '.webmanifest'])
export const execFileAsync = promisify(execFile)
export const scryptAsync = promisify(scrypt)
export const logger = pino({ level: process.env.LOG_LEVEL || 'info' })
