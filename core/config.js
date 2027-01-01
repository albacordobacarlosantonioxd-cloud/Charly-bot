import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import chalk from 'chalk'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const envPath = path.join(projectRoot, '.env')

// Cargar .env si existe sin sobrescribir variables ya definidas en process.env
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8')
  for (const line of envContent.split(/\r?\n/)) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/)
    if (!match || match[1].startsWith('#')) continue
    const [, name, rawValue] = match
    const value = rawValue.replace(/^(?:"(.*)"|'(.*)')$/, (_, dq, sq) => dq ?? sq)
    if (process.env[name] === undefined) process.env[name] = value
  }
}

const parseList = (value) =>
  String(value || '')
    .split(',')
    .map((entry) => entry.replace(/[^\d]/g, '').trim())
    .filter(Boolean)

global.core = 'core'
global.botname = process.env.BOT_NAME?.trim() || 'Charly-EvoBot'
global.botNumber = String(process.env.BOT_NUMBER || '').replace(/[^\d]/g, '')
global.wm = global.botname
global.author = process.env.BOT_AUTHOR?.trim() || global.botname
global.packsticker = process.env.BOT_PACKNAME?.trim() || global.botname
global.sessions = process.env.SESSIONS_DIR?.trim() || 'sessions'
global.prefix = /^[#/!.]/

global.owner = parseList(process.env.BOT_OWNER).map((num) => [num, 'Owner', true])
global.mods = parseList(process.env.BOT_MODS)
global.prems = parseList(process.env.BOT_PREMS)

const evoBaseUrl = (process.env.EVO_API_URL || 'https://api.evogb.org').replace(/\/+$/, '')

global.APIs = {
  evogb: evoBaseUrl
}

global.APIKeys = {
  [evoBaseUrl]: process.env.EVO_API_KEY?.trim() || ''
}

global.API = (name, endpoint = '/', query = {}, apikeyQueryName = '') => {
  const base = name in global.APIs ? global.APIs[name] : name
  const params = new URLSearchParams(
    Object.entries({
      ...query,
      ...(apikeyQueryName && global.APIKeys[base]
        ? { [apikeyQueryName]: global.APIKeys[base] }
        : {})
    }).filter(([, v]) => v !== undefined && v !== null && v !== '')
  )
  const qs = params.toString()
  return `${base}${endpoint}${qs ? `?${qs}` : ''}`
}

export function normalizeJid(jid = '') {
  const value = String(jid || '').trim()
  if (!value) return ''
  const [userPart, domainPart] = value.split('@')
  const cleanUser = userPart.split(':')[0]
  if (!domainPart) {
    const digits = cleanUser.replace(/[^\d]/g, '')
    return digits ? `${digits}@s.whatsapp.net` : ''
  }
  return `${cleanUser}@${domainPart}`
}

export function getNumber(jid = '') {
  return normalizeJid(jid).split('@')[0].replace(/[^\d]/g, '')
}

export function isOwner(jid = '') {
  const num = getNumber(jid)
  if (!num) return false
  return global.owner.some((entry) => {
    const ownerNum = Array.isArray(entry) ? entry[0] : entry
    return String(ownerNum).replace(/[^\d]/g, '') === num
  })
}

export function isMod(jid = '') {
  const num = getNumber(jid)
  if (!num) return false
  return isOwner(jid) || global.mods.some((m) => String(m).replace(/[^\d]/g, '') === num)
}

export function isPrems(jid = '') {
  const num = getNumber(jid)
  if (!num) return false
  if (isOwner(jid)) return true
  if (global.prems.some((p) => String(p).replace(/[^\d]/g, '') === num)) return true
  const user = global.db?.data?.users?.[normalizeJid(jid)]
  return Boolean(user?.premium)
}

global.normalizeJid = normalizeJid
global.isOwner = isOwner
global.isMod = isMod
global.isPrems = isPrems

// Hot-reload del archivo de configuración
fs.unwatchFile(__filename)
fs.watchFile(__filename, async () => {
  fs.unwatchFile(__filename)
  console.log(chalk.yellowBright(`[CONFIG] Recargando ${path.basename(__filename)}...`))
  try {
    await import(`${import.meta.url}?update=${Date.now()}`)
  } catch (error) {
    console.error('[CONFIG] Error al recargar:', error?.message || error)
  }
})
