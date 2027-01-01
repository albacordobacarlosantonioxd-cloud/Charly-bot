import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'
import { safeMediaFilename } from '../core/downloaders.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const inputUrl = String(text || m.quoted?.text || '').trim()
  if (!inputUrl || !/^https?:\/\//i.test(inputUrl)) {
    return m.reply(`📁 *Ingresa un enlace válido de Google Drive.*\n📌 *Ejemplo:* ${usedPrefix + command} https://drive.google.com/file/d/...`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    const data = await evoGet('/dl/google-drive', { url: inputUrl })
    if (!apiSucceeded(data)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ No se pudo obtener el archivo. Asegúrate de que el enlace sea público.')
    }

    const res = extractMediaItem(data)
    const downloadUrl = extractMediaUrl(data)
    if (!downloadUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ La API no devolvió un enlace de descarga.')
    }

    const fileName = safeMediaFilename(res.fileName || res.filename || res.name, 'archivo-gdrive')
    const mimetype = res.mimetype || res.mimeType || 'application/octet-stream'
    const caption = [
      '📁 *GOOGLE DRIVE DL*',
      `• *Nombre:* ${fileName}`,
      `• *Tamaño:* ${res.fileSize || res.size || 'Desconocido'}`,
      `• *Tipo:* ${mimetype}`
    ].join('\n')

    await conn.sendMessage(m.chat, {
      document: { url: downloadUrl },
      fileName,
      mimetype,
      caption
    }, { quoted: m })

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[DRIVE]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ Error de conexión con el servidor de Google Drive.')
  }
}

handler.help = ['drive <url>']
handler.tags = ['descargas']
handler.command = ['drive']

export default handler
