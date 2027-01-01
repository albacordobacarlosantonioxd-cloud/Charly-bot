import chalk from 'chalk'
import { jidNormalizedUser } from '@whiskeysockets/baileys'
import { smsg } from '../lib/simple.js'
import { sanitizeErrorMessage } from './evogb.js'

const jidCache = new Map()
const metadataCache = new Map()
const metadataInflight = new Map()

const GROUP_JID_TTL_MS = 24 * 60 * 60 * 1000
const DM_JID_TTL_MS = 7 * 24 * 60 * 60 * 1000
const METADATA_TTL_MS = 5 * 60 * 1000
const HOOK_TIMEOUT_MS = 20_000
const CMD_TIMEOUT_MS = 120_000

function safeNormalize(jid) {
  if (!jid || typeof jid !== 'string') return ''
  try {
    return jidNormalizedUser(jid)
  } catch {
    return jid
  }
}

function getCachedJid(lid) {
  const entry = jidCache.get(lid)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    jidCache.delete(lid)
    return null
  }
  return entry.jid
}

function setCachedJid(lid, jid, isGroup = false) {
  if (!lid || !jid) return
  jidCache.set(lid, {
    jid,
    expiresAt: Date.now() + (isGroup ? GROUP_JID_TTL_MS : DM_JID_TTL_MS)
  })
}

async function safeRun(fn, label = 'task', timeoutMs = CMD_TIMEOUT_MS) {
  let timer
  try {
    return await Promise.race([
      Promise.resolve().then(fn),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Tiempo de espera agotado en ${label} (${timeoutMs}ms)`)
          err.name = 'TimeoutError'
          reject(err)
        }, timeoutMs)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function getGroupMetadataCached(conn, chatId) {
  if (!chatId?.endsWith('@g.us')) return null
  const cached = metadataCache.get(chatId)
  if (cached && Date.now() < cached.expiresAt) return cached.data

  if (metadataInflight.has(chatId)) {
    return metadataInflight.get(chatId)
  }

  const promise = safeRun(() => conn.groupMetadata(chatId), 'groupMetadata', 10_000)
    .then((data) => {
      metadataCache.set(chatId, { data, expiresAt: Date.now() + METADATA_TTL_MS })
      // Guardar mappings @lid -> @s.whatsapp.net desde los participantes
      if (Array.isArray(data?.participants)) {
        for (const p of data.participants) {
          if (p?.lid && p?.id && p.id.endsWith('@s.whatsapp.net')) {
            setCachedJid(safeNormalize(p.lid), safeNormalize(p.id), true)
          } else if (p?.id?.endsWith('@lid') && p?.phoneNumber) {
            setCachedJid(safeNormalize(p.id), safeNormalize(p.phoneNumber), true)
          }
        }
      }
      return data
    })
    .catch(() => null)
    .finally(() => metadataInflight.delete(chatId))

  metadataInflight.set(chatId, promise)
  return promise
}

async function resolveSenderJid(conn, m, groupMetadata = null) {
  const candidates = [
    m.senderResolved,
    m.sender,
    m.key?.participantAlt,
    m.key?.senderPn,
    m.senderPn,
    m.phoneNumber
  ].filter(Boolean).map(safeNormalize)

  // Si ya tenemos un @s.whatsapp.net directo
  for (const candidate of candidates) {
    if (candidate.endsWith('@s.whatsapp.net')) return candidate
  }

  const lidCandidate = candidates.find((c) => c.endsWith('@lid'))
  if (!lidCandidate) return candidates[0] || ''

  const cached = getCachedJid(lidCandidate)
  if (cached) return cached

  // Buscar en signalRepository.lidMapping
  try {
    const lidMapping = conn?.signalRepository?.lidMapping
    if (lidMapping && typeof lidMapping.getPNForLID === 'function') {
      const pn = await safeRun(() => lidMapping.getPNForLID(lidCandidate), 'getPNForLID', 3000)
      if (pn) {
        const normalizedPn = safeNormalize(String(pn).includes('@') ? pn : `${pn}@s.whatsapp.net`)
        if (normalizedPn.endsWith('@s.whatsapp.net')) {
          setCachedJid(lidCandidate, normalizedPn, m.isGroup)
          return normalizedPn
        }
      }
    }
  } catch {}

  // Buscar en groupMetadata.participants
  if (Array.isArray(groupMetadata?.participants)) {
    const found = groupMetadata.participants.find(
      (p) => safeNormalize(p?.lid) === lidCandidate || safeNormalize(p?.id) === lidCandidate
    )
    const real = found?.phoneNumber || (found?.id?.endsWith('@s.whatsapp.net') ? found.id : null)
    if (real) {
      const normalized = safeNormalize(real)
      setCachedJid(lidCandidate, normalized, m.isGroup)
      return normalized
    }
  }

  return lidCandidate
}

function ensureUser(jid, fallbackName = '') {
  const data = global.db.data
  if (!data.users[jid]) {
    data.users[jid] = {
      name: fallbackName || '',
      exp: 0,
      monedas: 0,
      level: 0,
      registered: false,
      premium: false,
      banned: false,
      warn: 0
    }
  } else if (fallbackName && !data.users[jid].name) {
    data.users[jid].name = fallbackName
  }
  return data.users[jid]
}

function ensureChat(chatId) {
  const data = global.db.data
  if (!data.chats[chatId]) {
    data.chats[chatId] = {
      antiLink: false,
      welcome: false,
      antidelete: false,
      antispam: false,
      isBanned: false
    }
  }
  return data.chats[chatId]
}

function ensureSettings(botJid) {
  const data = global.db.data
  if (!data.settings[botJid]) {
    data.settings[botJid] = {
      self: false,
      restrict: true,
      antiPrivate: false,
      autoread: false
    }
  }
  return data.settings[botJid]
}

function dfail(type, m) {
  const messages = {
    rowner: '🔒 Este comando solo puede ser usado por el *creador principal* del bot.',
    owner: '🔒 Este comando solo puede ser usado por el *owner* del bot.',
    mods: '🛡️ Este comando solo puede ser usado por *moderadores* del bot.',
    premium: '💎 Este comando es exclusivo para usuarios *premium*.',
    group: '👥 Este comando solo funciona en *grupos*.',
    private: '💬 Este comando solo funciona en *chat privado*.',
    admin: '👮 Necesitas ser *administrador del grupo* para usar este comando.',
    botAdmin: '🤖 Necesito ser *administrador del grupo* para ejecutar esta acción.',
    register: '📝 Necesitas estar *registrado* para usar este comando.',
    monedas: '💰 No tienes suficientes *monedas* para usar este comando.',
    level: '⭐ Tu *nivel* es insuficiente para usar este comando.'
  }
  const msg = messages[type]
  if (msg) return m.reply(msg).catch(() => {})
}

global.dfail = dfail

export async function handler(chatUpdate) {
  if (!chatUpdate || !Array.isArray(chatUpdate.messages) || !chatUpdate.messages.length) return
  const rawMessage = chatUpdate.messages[chatUpdate.messages.length - 1]
  if (!rawMessage?.message) return

  const conn = this
  const m = smsg(conn, rawMessage)
  if (!m || !m.chat || m.chat === 'status@broadcast') return

  const botJid = safeNormalize(conn?.user?.id || '')
  const groupMetadata = m.isGroup ? await getGroupMetadataCached(conn, m.chat) : null
  const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : []

  const sender = await resolveSenderJid(conn, m, groupMetadata)
  m.senderResolved = sender
  if (!m.sender || m.sender.endsWith('@lid')) {
    m.sender = sender
  }

  // Unificar registros antiguos @lid si ya se resolvió a @s.whatsapp.net
  if (global.db?.data?.users && sender.endsWith('@s.whatsapp.net')) {
    const rawLid = m.key?.participant?.endsWith('@lid') ? safeNormalize(m.key.participant) : null
    if (rawLid && rawLid !== sender && global.db.data.users[rawLid] && !global.db.data.users[sender]) {
      global.db.data.users[sender] = global.db.data.users[rawLid]
      delete global.db.data.users[rawLid]
    }
  }

  const user = ensureUser(sender, m.pushName)
  const chat = ensureChat(m.chat)
  const settings = ensureSettings(botJid)

  if (settings.self && !m.fromMe && !global.isOwner(sender)) return

  const isROwner = global.isOwner(sender)
  const isOwner = isROwner || m.fromMe
  const isMods = isOwner || global.isMod(sender)
  const isPrems = isOwner || global.isPrems(sender)

  const participantMatch = (targetJid) => {
    if (!targetJid) return false
    const norm = safeNormalize(targetJid)
    return participants.find(
      (p) =>
        safeNormalize(p?.id) === norm ||
        safeNormalize(p?.lid) === norm ||
        safeNormalize(p?.phoneNumber) === norm
    )
  }

  const userParticipant = m.isGroup ? participantMatch(sender) || participantMatch(m.key?.participant) : null
  const botParticipant = m.isGroup ? participantMatch(botJid) || participantMatch(conn?.user?.lid) : null

  const isAdmin = Boolean(userParticipant?.admin === 'admin' || userParticipant?.admin === 'superadmin')
  const isBotAdmin = Boolean(botParticipant?.admin === 'admin' || botParticipant?.admin === 'superadmin')

  const getUserDisplay = (jid = sender) => {
    const norm = safeNormalize(jid)
    return global.db?.data?.users?.[norm]?.name || norm.split('@')[0] || 'Usuario'
  }

  const plugins = global.plugins || {}

  // Hook: all
  for (const [name, plugin] of Object.entries(plugins)) {
    if (plugin?.all && typeof plugin.all === 'function') {
      try {
        await safeRun(
          () => plugin.all.call(conn, m, { chatUpdate, conn, isAdmin, isBotAdmin, isOwner, isROwner, isPrems, isMods }),
          `all:${name}`,
          HOOK_TIMEOUT_MS
        )
      } catch (error) {
        console.error(chalk.red(`[PLUGIN ALL ERROR] ${name}:`), sanitizeErrorMessage(error))
      }
    }
  }

  const textBody = String(m.text || '')
  const prefixMatch = textBody.match(global.prefix)
  const usedPrefix = prefixMatch ? prefixMatch[0] : ''

  // Hook: before
  for (const [name, plugin] of Object.entries(plugins)) {
    if (plugin?.before && typeof plugin.before === 'function') {
      try {
        const stop = await safeRun(
          () =>
            plugin.before.call(conn, m, {
              match: prefixMatch,
              conn,
              participants,
              groupMetadata,
              user,
              chat,
              settings,
              isAdmin,
              isBotAdmin,
              isOwner,
              isROwner,
              isMods,
              isPrems,
              usedPrefix
            }),
          `before:${name}`,
          HOOK_TIMEOUT_MS
        )
        if (stop) return
      } catch (error) {
        console.error(chalk.red(`[PLUGIN BEFORE ERROR] ${name}:`), sanitizeErrorMessage(error))
      }
    }
  }

  if (!usedPrefix || m.isBaileys) return

  const withoutPrefix = textBody.slice(usedPrefix.length).trim()
  if (!withoutPrefix) return

  const [rawCommand, ...args] = withoutPrefix.split(/\s+/)
  const command = String(rawCommand || '').toLowerCase()
  const text = args.join(' ').trim()

  // Buscar plugin que coincida con el comando
  let matchedName = null
  let matchedPlugin = null

  for (const [name, plugin] of Object.entries(plugins)) {
    if (!plugin || typeof plugin !== 'function' || !plugin.command) continue
    const cmdDef = plugin.command
    let isMatch = false
    if (Array.isArray(cmdDef)) {
      isMatch = cmdDef.some((c) => (c instanceof RegExp ? c.test(command) : String(c).toLowerCase() === command))
    } else if (cmdDef instanceof RegExp) {
      isMatch = cmdDef.test(command)
    } else if (typeof cmdDef === 'string') {
      isMatch = cmdDef.toLowerCase() === command
    }
    if (isMatch) {
      matchedName = name
      matchedPlugin = plugin
      break
    }
  }

  if (!matchedPlugin) return

  if (chat.isBanned && !isOwner) {
    return m.reply('⛔ Este chat se encuentra baneado para el uso del bot.')
  }
  if (user.banned && !isOwner) {
    return m.reply('⛔ Estás baneado y no puedes usar comandos del bot.')
  }

  // Validación de flags de permisos y requisitos
  if (matchedPlugin.rowner && !isROwner) return dfail('rowner', m)
  if (matchedPlugin.owner && !isOwner) return dfail('owner', m)
  if (matchedPlugin.mods && !isMods) return dfail('mods', m)
  if (matchedPlugin.premium && !isPrems) return dfail('premium', m)
  if (matchedPlugin.group && !m.isGroup) return dfail('group', m)
  if (matchedPlugin.private && m.isGroup) return dfail('private', m)
  if (matchedPlugin.admin && !isAdmin && !isOwner) return dfail('admin', m)
  if (matchedPlugin.botAdmin && !isBotAdmin) return dfail('botAdmin', m)
  if (matchedPlugin.register && !user.registered) return dfail('register', m)
  if (matchedPlugin.monedas && user.monedas < matchedPlugin.monedas && !isOwner) {
    return dfail('monedas', m)
  }
  if (matchedPlugin.level && user.level < matchedPlugin.level && !isOwner) {
    return dfail('level', m)
  }

  const extra = {
    conn,
    args,
    text,
    usedPrefix,
    command,
    participants,
    groupMetadata,
    user,
    chat,
    settings,
    isAdmin,
    isBotAdmin,
    isOwner,
    isROwner,
    isMods,
    isPrems,
    getUserDisplay
  }

  try {
    await safeRun(() => matchedPlugin.call(conn, m, extra), `cmd:${command}`, CMD_TIMEOUT_MS)

    if (matchedPlugin.monedas && !isOwner) {
      user.monedas = Math.max(0, user.monedas - matchedPlugin.monedas)
    }
    if (matchedPlugin.exp) {
      user.exp += Number(matchedPlugin.exp) || 0
    }

    // Estadísticas
    const stats = global.db.data.stats
    const now = Date.now()
    if (!stats[matchedName]) {
      stats[matchedName] = { total: 0, success: 0, last: now }
    }
    stats[matchedName].total += 1
    stats[matchedName].success += 1
    stats[matchedName].last = now

    if (global.db) {
      global.db.write().catch(() => {})
    }
  } catch (error) {
    console.error(chalk.red(`[COMMAND ERROR] ${usedPrefix}${command}:`), sanitizeErrorMessage(error))
    await m.reply(`⚠️ *Ocurrió un error al ejecutar* \`${usedPrefix + command}\`.`).catch(() => {})
  } finally {
    if (typeof matchedPlugin.after === 'function') {
      try {
        await safeRun(() => matchedPlugin.after.call(conn, m, extra), `after:${matchedName}`, HOOK_TIMEOUT_MS)
      } catch (error) {
        console.error(chalk.red(`[PLUGIN AFTER ERROR] ${matchedName}:`), sanitizeErrorMessage(error))
      }
    }
  }
}

export default handler
