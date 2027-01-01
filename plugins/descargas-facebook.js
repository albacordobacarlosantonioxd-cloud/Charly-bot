import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'

const FB_REGEX = /https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.watch|fb\.com)\/[^\s]+/i
const FACEBOOK_V2_TIMEOUT = 60_000

function getDirectMediaType(buffer) {
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') return { field: 'video', mimetype: 'video/mp4' }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { field: 'image', mimetype: 'image/jpeg' }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { field: 'image', mimetype: 'image/png' }
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { field: 'image', mimetype: 'image/webp' }
  }
  return null
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const rawText = String(text || m.quoted?.text || '').trim()
  const match = rawText.match(FB_REGEX)

  if (!match) {
    return m.reply(`📥 *Ingresa un enlace válido de Facebook.*\n📌 *Ejemplo:* ${usedPrefix + command} https://www.facebook.com/...`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    let data = await evoGet('/dl/facebookv2', { url: match[0] }, {
      responseType: 'arrayBuffer',
      timeout: FACEBOOK_V2_TIMEOUT
    })

    if (Buffer.isBuffer(data)) {
      let firstByte = 0
      while ([0x09, 0x0a, 0x0d, 0x20].includes(data[firstByte])) firstByte += 1

      if (data[firstByte] === 0x7b || data[firstByte] === 0x5b) {
        data = JSON.parse(data.toString('utf8'))
      } else {
        const directMedia = getDirectMediaType(data)
        if (!directMedia) throw new Error('Evo devolvió un archivo multimedia con formato no compatible.')
        const ext = directMedia.mimetype.split('/')[1]
        await conn.sendMessage(m.chat, {
          [directMedia.field]: data,
          mimetype: directMedia.mimetype,
          ...(directMedia.field === 'video' ? { fileName: `facebook.${ext}` } : {}),
          caption: '📥 *Facebook*'
        }, { quoted: m })
        await m.react?.('✅').catch(() => {})
        return
      }
    }

    if (!apiSucceeded(data)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ La API no devolvió un resultado válido de Facebook.')
    }

    const media = extractMediaItem(data)
    const downloadUrl = extractMediaUrl(data)
    if (!downloadUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ No se encontró el enlace de descarga de Facebook.')
    }

    await conn.sendMessage(m.chat, {
      video: { url: downloadUrl },
      mimetype: media.mimetype || 'video/mp4',
      caption: `📥 *${media.title || 'Facebook'}*`
    }, { quoted: m })

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[FACEBOOK]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    return m.reply(
      isTimeout
        ? '⚠️ Evo tardó demasiado en procesar el enlace de Facebook. Intenta de nuevo.'
        : '❌ Error al conectar con la API de Evo para Facebook.'
    )
  }
}

handler.help = ['facebook <url>', 'fb <url>']
handler.tags = ['descargas']
handler.command = ['facebook', 'fb']

export default handler
