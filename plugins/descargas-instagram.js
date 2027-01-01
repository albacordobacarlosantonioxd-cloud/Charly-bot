import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'

const IG_REGEX = /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/[^\s]+/i

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const rawText = String(text || m.quoted?.text || '').trim()
  const match = rawText.match(IG_REGEX)

  if (!match) {
    return m.reply(`📥 *Ingresa un enlace válido de Instagram.*\n📌 *Ejemplo:* ${usedPrefix + command} https://www.instagram.com/reel/...`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    const data = await evoGet('/dl/instagram', { url: match[0] })
    if (!apiSucceeded(data)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ La API no devolvió un resultado válido de Instagram.')
    }

    const media = extractMediaItem(data)
    const downloadUrl = extractMediaUrl(data)
    if (!downloadUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ No se encontró el enlace de descarga.')
    }

    const title = media.title || media.name || 'Instagram'
    const mediaType = `${media.type || media.mimetype || media.mimeType || ''}`.toLowerCase()
    const isImage = /image/i.test(mediaType) || /\.(jpe?g|png|webp)(\?|$)/i.test(downloadUrl)
    const caption = `📥 *${title}*`

    if (isImage) {
      await conn.sendMessage(m.chat, { image: { url: downloadUrl }, caption }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, {
        video: { url: downloadUrl },
        mimetype: media.mimetype || 'video/mp4',
        caption
      }, { quoted: m })
    }

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[INSTAGRAM]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ Error al conectar con la API de Evo para Instagram.')
  }
}

handler.help = ['instagram <url>', 'ig <url>']
handler.tags = ['descargas']
handler.command = ['instagram', 'ig']

export default handler
