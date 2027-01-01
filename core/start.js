import './config.js'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Boom } from '@hapi/boom'
import chalk from 'chalk'
import NodeCache from 'node-cache'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import syntaxerror from 'syntax-error'
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState
} from '@whiskeysockets/baileys'
import db from '../lib/database.js'
import { handler } from './handler.js'
import { sanitizeErrorMessage } from './evogb.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const pluginFolder = path.resolve(__dirname, '../plugins')
const tmpFolder = path.join(projectRoot, 'tmp')

const FALLBACK_BAILEYS_VERSION = [2, 3000, 1027934701]
const TMP_MAX_AGE_MS = 30 * 60 * 1000
const PREKEY_MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAINTENANCE_INTERVAL_MS = 10 * 60 * 1000

const msgRetryCounterCache = new NodeCache({ stdTTL: 300, checkperiod: 60 })
const logger = pino({ level: process.env.LOG_LEVEL || 'silent' })

global.db = db
global.plugins = {}
global.reconnecting = false
global.conn = null

let isCleaning = false
let reconnectAttempt = 0
let maintenanceTimer = null
let pluginWatcher = null

function withTimeout(promise, ms = 10_000, label = 'operación') {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout (${ms}ms) en ${label}`)), ms)
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function askQuestion(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close()
      resolve(String(answer || '').trim())
    })
  })
}

async function resolveAuthMethod(hasRegisteredCreds) {
  if (hasRegisteredCreds) return 'existing'
  if (process.argv.includes('qr')) return 'qr'
  if (process.argv.includes('code')) return 'code'
  if (!process.stdin.isTTY) return 'qr'

  console.log(chalk.cyan('\nSelecciona el método de vinculación:'))
  console.log(chalk.white('  1) Código QR'))
  console.log(chalk.white('  2) Código de vinculación de 8 dígitos (Pairing Code)'))
  const answer = await askQuestion(chalk.yellow('Opción [1/2]: '))
  return answer === '2' ? 'code' : 'qr'
}

async function loadPlugin(fileName) {
  const filePath = path.join(pluginFolder, fileName)
  try {
    const code = await fsp.readFile(filePath, 'utf8')
    const err = syntaxerror(code, fileName, {
      sourceType: 'module',
      allowAwaitOutsideFunction: true
    })
    if (err) {
      console.error(chalk.red(`[PLUGINS] Error de sintaxis en ${fileName}:`), err.message)
      return false
    }

    const fileUrl = `${pathToFileURL(filePath).href}?update=${Date.now()}`
    const mod = await import(fileUrl)
    global.plugins[fileName] = mod.default || mod
    return true
  } catch (error) {
    console.error(chalk.red(`[PLUGINS] Error cargando ${fileName}:`), sanitizeErrorMessage(error))
    return false
  }
}

async function loadAllPlugins() {
  await fsp.mkdir(pluginFolder, { recursive: true })
  const entries = await fsp.readdir(pluginFolder)
  const jsFiles = entries.filter((f) => f.endsWith('.js')).sort()

  let loaded = 0
  for (const file of jsFiles) {
    if (await loadPlugin(file)) loaded += 1
  }
  console.log(chalk.green(`[PLUGINS] ${loaded}/${jsFiles.length} plugins cargados desde ${pluginFolder}`))
}

function watchPlugins() {
  if (pluginWatcher) return
  try {
    pluginWatcher = fs.watch(pluginFolder, async (eventType, fileName) => {
      if (!fileName || !fileName.endsWith('.js')) return
      const fullPath = path.join(pluginFolder, fileName)
      if (!fs.existsSync(fullPath)) {
        delete global.plugins[fileName]
        console.log(chalk.gray(`[PLUGINS] Eliminado: ${fileName}`))
        return
      }
      console.log(chalk.yellow(`[PLUGINS] Recargando (${eventType}): ${fileName}`))
      await loadPlugin(fileName)
    })
  } catch (error) {
    console.error(chalk.red('[PLUGINS] No se pudo iniciar watcher:'), sanitizeErrorMessage(error))
  }
}

async function clearTmp() {
  try {
    await fsp.mkdir(tmpFolder, { recursive: true })
    const files = await fsp.readdir(tmpFolder)
    const now = Date.now()
    for (const file of files) {
      const filePath = path.join(tmpFolder, file)
      const stat = await fsp.stat(filePath).catch(() => null)
      if (stat && stat.isFile() && now - stat.mtimeMs > TMP_MAX_AGE_MS) {
        await fsp.rm(filePath, { force: true }).catch(() => {})
      }
    }
  } catch {}
}

async function purgeSession() {
  const sessionDir = path.resolve(projectRoot, global.sessions)
  try {
    const files = await fsp.readdir(sessionDir)
    const now = Date.now()
    for (const file of files) {
      if (file === 'creds.json' || !file.startsWith('pre-key-')) continue
      const filePath = path.join(sessionDir, file)
      const stat = await fsp.stat(filePath).catch(() => null)
      if (stat && stat.isFile() && now - stat.mtimeMs > PREKEY_MAX_AGE_MS) {
        await fsp.rm(filePath, { force: true }).catch(() => {})
      }
    }
  } catch {}
}

async function purgeBadMAC() {
  const sessionDir = path.resolve(projectRoot, global.sessions)
  try {
    const files = await fsp.readdir(sessionDir)
    for (const file of files) {
      if (file === 'creds.json') continue
      if (file.startsWith('sender-key-') || file.startsWith('session-')) {
        await fsp.rm(path.join(sessionDir, file), { force: true }).catch(() => {})
      }
    }
    console.log(chalk.yellow('[MAINTENANCE] Sesiones corruptas (Bad MAC) limpiadas.'))
  } catch {}
}

async function runMaintenance() {
  if (isCleaning) return
  isCleaning = true
  try {
    await clearTmp()
    await purgeSession()
  } finally {
    isCleaning = false
  }
}

function autoReconnectV2(reasonCode) {
  if (global.reconnecting) return
  global.reconnecting = true
  reconnectAttempt += 1
  const delayMs = Math.min(30_000, 1500 * Math.pow(1.5, Math.min(reconnectAttempt, 8)))
  console.log(chalk.yellow(`[CONN] Reconectando en ${Math.round(delayMs / 1000)}s (intento #${reconnectAttempt}, razón: ${reasonCode})...`))

  setTimeout(() => {
    global.reconnecting = false
    startBot().catch((error) => {
      console.error(chalk.red('[CONN] Error al reconectar:'), sanitizeErrorMessage(error))
      autoReconnectV2('retry_error')
    })
  }, delayMs)
}

async function getBaileysVersion() {
  try {
    const { version } = await withTimeout(fetchLatestBaileysVersion(), 8000, 'fetchLatestBaileysVersion')
    return version
  } catch (error) {
    console.warn(chalk.yellow(`[CONN] Usando versión fallback de Baileys (${FALLBACK_BAILEYS_VERSION.join('.')}): ${sanitizeErrorMessage(error)}`))
    return FALLBACK_BAILEYS_VERSION
  }
}

export async function startBot() {
  const sessionDir = path.resolve(projectRoot, global.sessions)
  await fsp.mkdir(sessionDir, { recursive: true })
  await fsp.mkdir(tmpFolder, { recursive: true })

  await global.db.read()
  const { state, saveCreds } = await useMultiFileAuthState(sessionDir)
  const version = await getBaileysVersion()
  const authMethod = await resolveAuthMethod(Boolean(state.creds?.registered))

  const conn = makeWASocket({
    version,
    logger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'fatal' }))
    },
    msgRetryCounterCache,
    printQRInTerminal: false,
    browser: [global.botname || 'Charly-EvoBot', 'Chrome', '1.0.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false
  })

  global.conn = conn

  // Solicitar código de vinculación de 8 dígitos si aplica
  if (authMethod === 'code' && !conn.authState.creds.registered) {
    let phone = global.botNumber
    if (!phone && process.stdin.isTTY) {
      phone = (await askQuestion(chalk.yellow('Ingresa tu número de WhatsApp con código de país (ej. 521234567890): '))).replace(/[^\d]/g, '')
    }
    if (phone) {
      setTimeout(async () => {
        try {
          const code = await withTimeout(conn.requestPairingCode(phone), 15_000, 'requestPairingCode')
          const formatted = code?.match(/.{1,4}/g)?.join('-') || code
          console.log(chalk.green.bold(`\n🔑 Código de vinculación (8 dígitos): ${formatted}\n`))
        } catch (error) {
          console.error(chalk.red('[AUTH] Error generando pairing code:'), sanitizeErrorMessage(error))
        }
      }, 2500)
    } else {
      console.warn(chalk.yellow('[AUTH] No se proporcionó BOT_NUMBER para pairing code. Cambia a modo QR o configura BOT_NUMBER en .env.'))
    }
  }

  conn.ev.on('creds.update', saveCreds)

  conn.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr && authMethod === 'qr') {
      console.log(chalk.cyan('\n📲 Escanea este código QR con WhatsApp:\n'))
      qrcode.generate(qr, { small: true })
    }

    if (connection === 'open') {
      reconnectAttempt = 0
      global.reconnecting = false
      console.log(chalk.green.bold(`\n✅ ${global.botname} conectado correctamente como ${conn.user?.name || conn.user?.id || 'bot'}\n`))
    }

    if (connection === 'close') {
      const reason = new Boom(lastDisconnect?.error)?.output?.statusCode
      if (reason === DisconnectReason.badSession) {
        console.error(chalk.red(`[CONN] Sesión corrupta. Borra la carpeta "${global.sessions}" y vuelve a vincular.`))
        process.exit(1)
      } else if (reason === DisconnectReason.loggedOut) {
        console.error(chalk.red(`[CONN] Sesión cerrada desde WhatsApp. Borra la carpeta "${global.sessions}" y vuelve a vincular.`))
        process.exit(1)
      } else if (reason === DisconnectReason.connectionReplaced) {
        console.error(chalk.red('[CONN] Conexión reemplazada por otra sesión activa.'))
        process.exit(1)
      } else if (
        reason === DisconnectReason.connectionClosed ||
        reason === DisconnectReason.connectionLost ||
        reason === DisconnectReason.restartRequired ||
        reason === DisconnectReason.timedOut ||
        reason === undefined
      ) {
        autoReconnectV2(reason ?? 'unknown')
      } else {
        autoReconnectV2(reason)
      }
    }
  })

  conn.ev.on('messages.upsert', async (chatUpdate) => {
    try {
      await handler.call(conn, chatUpdate)
    } catch (error) {
      const msg = sanitizeErrorMessage(error)
      if (/Bad MAC|Failed to decrypt/i.test(msg)) {
        await purgeBadMAC()
      }
      console.error(chalk.red('[HANDLER ERROR]'), msg)
    }
  })

  if (!maintenanceTimer) {
    maintenanceTimer = setInterval(runMaintenance, MAINTENANCE_INTERVAL_MS)
    maintenanceTimer.unref?.()
  }

  return conn
}

process.on('uncaughtException', (error) => {
  const msg = sanitizeErrorMessage(error)
  if (/Bad MAC|Failed to decrypt/i.test(msg)) {
    purgeBadMAC().catch(() => {})
  }
  console.error(chalk.red('[UNCAUGHT EXCEPTION]'), msg)
})

process.on('unhandledRejection', (reason) => {
  const msg = sanitizeErrorMessage(reason)
  if (/Bad MAC|Failed to decrypt/i.test(msg)) {
    purgeBadMAC().catch(() => {})
  }
  console.error(chalk.red('[UNHANDLED REJECTION]'), msg)
})

process.on('SIGTERM', async () => {
  console.log(chalk.yellow('[START] Cerrando limpiamente...'))
  try {
    pluginWatcher?.close()
    await global.db.write()
    global.conn?.end?.(undefined)
  } catch {}
  process.exit(0)
})

await loadAllPlugins()
watchPlugins()
await startBot()
