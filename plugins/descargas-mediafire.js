import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'
import { safeMediaFilename } from '../core/downloaders.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || m.quoted?.text || '').trim()
  if (!query || !/^https?:\/\//i.test(query)) {
    return m.reply(`📦 *Ingresa un enlace válido de MediaFire.*\n📌 *Ejemplo:* ${usedPrefix + command} https://www.mediafire.com/file/...`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    const data = await evoGet('/dl/mediafire', { url: query }, { includeApiKey: false })
    if (!apiSucceeded(data)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ No se pudo obtener el archivo de MediaFire.')
    }

    const file = extractMediaItem(data)
    const downloadUrl = extractMediaUrl(data)
    if (!downloadUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ No se encontró el enlace de descarga.')
    }

    const name = safeMediaFilename(file.name || file.fileName || file.filename, 'archivo-mediafire')
    const type = file.type || file.mimetype || file.mimeType || 'application/octet-stream'
    const caption = [
      '📦 *MEDIAFIRE DL*',
      `• *Nombre:* ${name}`,
      `• *Peso:* ${file.size || file.fileSize || 'Desconocido'}`,
      `• *Tipo:* ${type}`
    ].join('\n')

    await conn.sendMessage(m.chat, {
      document: { url: downloadUrl },
      fileName: name,
      mimetype: /apk/i.test(type) ? 'application/vnd.android.package-archive' : type,
      caption
    }, { quoted: m })

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[MEDIAFIRE]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ Error al conectar con MediaFire.')
  }
}

handler.help = ['mediafire <url>', 'mf <url>']
handler.tags = ['descargas']
handler.command = ['mediafire', 'mf']

export default handler
