const GROUP_LINK_REGEX = /chat\.whatsapp\.com\/(?:invite\/)?([0-9A-Za-z]{20,24})/i
const CHANNEL_LINK_REGEX = /whatsapp\.com\/channel\/([0-9A-Za-z]+)/i

export async function before(m, { conn, chat, settings, isAdmin, isBotAdmin, isOwner }) {
  if (!m.isGroup) return false
  if (m.fromMe || m.isBaileys) return false
  if (!chat?.antiLink) return false
  if (isAdmin || isOwner) return false

  const text = String(m.text || '')
  if (!text) return false

  const hasGroupLink = GROUP_LINK_REGEX.test(text)
  const hasChannelLink = CHANNEL_LINK_REGEX.test(text)
  if (!hasGroupLink && !hasChannelLink) return false

  // Excluir el enlace de invitación propio del grupo
  if (hasGroupLink && isBotAdmin) {
    try {
      const ownCode = await conn.groupInviteCode(m.chat)
      const match = text.match(GROUP_LINK_REGEX)
      if (ownCode && match?.[1] === ownCode) {
        return false
      }
    } catch {}
  }

  const sender = m.senderResolved || m.sender
  await m.reply(`🚫 *Anti-Link activo*\n@${sender.split('@')[0]}, no se permiten enlaces externos en este grupo.`, m.chat, {
    mentions: [sender]
  }).catch(() => {})

  if (isBotAdmin) {
    try {
      await conn.sendMessage(m.chat, { delete: m.key })
    } catch {}

    if (settings?.restrict !== false) {
      try {
        await conn.groupParticipantsUpdate(m.chat, [sender], 'remove')
      } catch {}
    }
  }

  return true
}

export default { before }
