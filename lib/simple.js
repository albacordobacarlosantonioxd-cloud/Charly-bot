import { getContentType, jidNormalizedUser } from '@whiskeysockets/baileys'

function safeNormalizeJid(jid) {
  if (!jid || typeof jid !== 'string') return ''
  try {
    return jidNormalizedUser(jid)
  } catch {
    return jid
  }
}

function extractText(message, mtype) {
  if (!message || !mtype) return ''
  const msg = message[mtype]
  if (typeof msg === 'string') return msg
  if (!msg || typeof msg !== 'object') return ''
  return (
    msg.text ||
    msg.caption ||
    msg.conversation ||
    msg.contentText ||
    msg.selectedDisplayText ||
    msg.title ||
    msg.body?.text ||
    ''
  )
}

export function smsg(conn, m) {
  if (!m || typeof m !== 'object') return m

  if (m.key) {
    m.id = m.key.id || ''
    m.isBaileys = Boolean(
      m.id && (
        (m.id.startsWith('BAE5') && m.id.length === 16) ||
        (m.id.startsWith('3EB0') && m.id.length >= 12)
      )
    )
    m.chat = safeNormalizeJid(m.key.remoteJid || '')
    m.fromMe = Boolean(m.key.fromMe)
    m.isGroup = m.chat.endsWith('@g.us')

    const botJid = safeNormalizeJid(conn?.user?.id || '')
    const rawSender = m.fromMe
      ? botJid
      : m.isGroup
        ? (m.key.participantAlt || m.key.participant || m.participant || m.chat)
        : (m.key.remoteJidAlt || m.key.senderPn || m.chat)

    m.sender = safeNormalizeJid(rawSender || '')
  }

  if (m.message) {
    // Desenvolver mensajes efímeros / viewOnce si existen
    const rootType = getContentType(m.message)
    if (
      rootType === 'ephemeralMessage' ||
      rootType === 'viewOnceMessage' ||
      rootType === 'viewOnceMessageV2' ||
      rootType === 'viewOnceMessageV2Extension'
    ) {
      const inner = m.message[rootType]?.message
      if (inner) m.message = inner
    }

    m.mtype = getContentType(m.message)
    m.msg = m.mtype ? m.message[m.mtype] : null
    m.text = String(extractText(m.message, m.mtype) || '')

    const contextInfo = m.msg?.contextInfo || {}
    m.mentionedJid = Array.isArray(contextInfo.mentionedJid)
      ? contextInfo.mentionedJid.map(safeNormalizeJid).filter(Boolean)
      : []

    if (contextInfo.quotedMessage) {
      const quotedMessage = contextInfo.quotedMessage
      const qtype = getContentType(quotedMessage)
      const qmsg = qtype ? quotedMessage[qtype] : null
      const qsender = safeNormalizeJid(contextInfo.participant || '')

      m.quoted = {
        key: {
          remoteJid: m.chat,
          fromMe: qsender === safeNormalizeJid(conn?.user?.id || ''),
          id: contextInfo.stanzaId || '',
          participant: qsender
        },
        id: contextInfo.stanzaId || '',
        chat: m.chat,
        sender: qsender,
        mtype: qtype,
        msg: qmsg,
        message: quotedMessage,
        text: String(extractText(quotedMessage, qtype) || ''),
        reply: async (text, options = {}) => {
          return conn.sendMessage(m.chat, { text: String(text), ...options }, { quoted: m.quoted })
        },
        delete: async () => {
          return conn.sendMessage(m.chat, { delete: m.quoted.key })
        }
      }
    } else {
      m.quoted = null
    }
  } else {
    m.mtype = ''
    m.msg = null
    m.text = ''
    m.quoted = null
    m.mentionedJid = []
  }

  m.reply = async (text, chatId = m.chat, options = {}) => {
    if (!conn) return null
    if (typeof text === 'string') {
      return conn.sendMessage(chatId, { text, ...options }, { quoted: m })
    }
    return conn.sendMessage(chatId, text, { quoted: m, ...options })
  }

  m.react = async (emoji) => {
    if (!conn || !m.key) return null
    return conn.sendMessage(m.chat, {
      react: {
        text: String(emoji || ''),
        key: m.key
      }
    })
  }

  return m
}
