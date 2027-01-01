import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'
import {
  extractFirstSearchResult,
  extractYouTubeUrl,
  formatMediaDetails,
  getMediaDurationSeconds,
  normalizeYouTubeUrl,
  safeMediaFilename
} from '../core/downloaders.js'

const VIDEO_QUALITY = '480'
const MAX_MEDIA_BYTES = 100 * 1024 * 1024

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || m.quoted?.text || '').trim()
  if (!query) {
    return m.reply(`⚠️ *Escribe una búsqueda o un enlace de YouTube.*\n📌 *Ejemplo:* ${usedPrefix + command} Que Loke`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    let youtubeUrl = normalizeYouTubeUrl(query)
    let searchItem = null

    if (!youtubeUrl) {
      const searchData = await evoGet('/search/yt', { query })
      if (!apiSucceeded(searchData)) {
        await m.react?.('❌').catch(() => {})
        return m.reply('⚠️ No se encontraron resultados de YouTube.')
      }
      searchItem = extractFirstSearchResult(searchData)
      youtubeUrl = extractYouTubeUrl(searchItem)
      if (!youtubeUrl) {
        await m.react?.('❌').catch(() => {})
        return m.reply('⚠️ El primer resultado no incluyó un enlace válido de YouTube.')
      }
    }

    const data = await evoGet('/dl/ytmp4', { url: youtubeUrl, quality: VIDEO_QUALITY })
    if (!apiSucceeded(data)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ Evo no pudo descargar el video de YouTube.')
    }

    const video = extractMediaItem(data)
    const videoUrl = extractMediaUrl(data)
    if (!videoUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ La API no devolvió un enlace de video.')
    }

    const videoRes = await fetch(videoUrl, { signal: AbortSignal.timeout(120_000) })
    if (!videoRes.ok) throw new Error(`El archivo de video respondió con HTTP ${videoRes.status}`)

    const contentType = videoRes.headers.get('content-type')?.toLowerCase() || ''
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
      throw new Error('El enlace de descarga no devolvió un archivo de video válido.')
    }

    const videoBuffer = Buffer.from(await videoRes.arrayBuffer())
    if (!videoBuffer.length) throw new Error('El archivo de video está vacío.')
    if (videoBuffer.length > MAX_MEDIA_BYTES) throw new Error('El video supera el límite permitido (100 MB).')

    const details = { ...(searchItem || {}), ...video, sourceUrl: youtubeUrl }
    const title = safeMediaFilename(details.title || details.name, 'youtube-video')
    const seconds = getMediaDurationSeconds(details)

    await conn.sendMessage(m.chat, {
      video: videoBuffer,
      mimetype: 'video/mp4',
      fileName: `${title}.mp4`,
      caption: formatMediaDetails(details, 'YouTube MP4'),
      ...(seconds ? { seconds } : {})
    }, { quoted: m })

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[YTMP4]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ No se pudo completar la descarga del video de YouTube.')
  }
}

handler.help = ['ytmp4 <búsqueda|url>']
handler.tags = ['descargas']
handler.command = ['ytmp4']

export default handler
