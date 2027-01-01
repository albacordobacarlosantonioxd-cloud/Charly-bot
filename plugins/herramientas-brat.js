import { apiSucceeded, evoGet, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'

const MAX_MEDIA_BYTES = 15 * 1024 * 1024

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const prompt = String(text || m.quoted?.text || '').trim()
  if (!prompt) {
    return m.reply(`⚠️ *Uso correcto:* ${usedPrefix + command} <texto>\n📌 *Ejemplo:* ${usedPrefix + command} Charly`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    const response = await evoGet('/tools/brat', {
      text: prompt,
      animated: 'false'
    }, { responseType: 'auto', timeout: 30_000 })

    let mediaBuffer
    if (Buffer.isBuffer(response)) {
      mediaBuffer = response
    } else {
      if (!apiSucceeded(response)) throw new Error('Evo no pudo generar la imagen Brat.')
      const mediaUrl = extractMediaUrl(response)
      if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) {
        throw new Error('La respuesta de Evo no incluyó una URL válida.')
      }
      const res = await fetch(mediaUrl, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`Error descargando archivo generado (HTTP ${res.status}).`)
      mediaBuffer = Buffer.from(await res.arrayBuffer())
    }

    if (!mediaBuffer.length || mediaBuffer.length > MAX_MEDIA_BYTES) {
      throw new Error('El archivo generado está vacío o supera el tamaño permitido (15 MB).')
    }

    const isWebp =
      mediaBuffer.length >= 12 &&
      mediaBuffer.toString('ascii', 0, 4) === 'RIFF' &&
      mediaBuffer.toString('ascii', 8, 12) === 'WEBP'

    if (isWebp) {
      await conn.sendMessage(m.chat, { sticker: mediaBuffer }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, { image: mediaBuffer, caption: `✨ *Brat:* ${prompt}` }, { quoted: m })
    }

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[BRAT]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ *No se pudo generar el Brat.*')
  }
}

handler.help = ['brat <texto>']
handler.tags = ['herramientas']
handler.command = ['brat']

export default handler
