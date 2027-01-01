import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'
import {
  extractFirstSearchResult,
  extractYouTubeUrl,
  formatMediaDetails,
  getMediaDurationSeconds,
  getMediaThumbnail,
  normalizeYouTubeUrl,
  safeMediaFilename,
  sendMediaDetails
} from '../core/downloaders.js'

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

    const data = await evoGet('/dl/ytmp3', { url: youtubeUrl })
    if (!apiSucceeded(data)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ Evo no pudo descargar el audio de YouTube.')
    }

    const audio = extractMediaItem(data)
    const audioUrl = extractMediaUrl(data)
    if (!audioUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ La API no devolvió un enlace de audio.')
    }

    const details = { ...(searchItem || {}), ...audio, sourceUrl: youtubeUrl }
    const thumbnail = getMediaThumbnail(details)
    if (thumbnail) {
      await conn.sendMessage(m.chat, {
        image: { url: thumbnail },
        caption: formatMediaDetails(details, 'YouTube MP3')
      }, { quoted: m })
    } else {
      await sendMediaDetails(conn, m, details, 'YouTube MP3')
    }

    const title = safeMediaFilename(details.title || details.name, 'youtube-audio')
    const seconds = getMediaDurationSeconds(details)
    await conn.sendMessage(m.chat, {
      audio: { url: audioUrl },
      mimetype: audio.mimetype || audio.mimeType || 'audio/mpeg',
      fileName: `${title}.mp3`,
      ...(seconds ? { seconds } : {})
    }, { quoted: m })

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[YTMP3]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ No se pudo completar la descarga de YouTube MP3.')
  }
}

handler.help = ['ytmp3 <búsqueda|url>']
handler.tags = ['descargas']
handler.command = ['ytmp3']

export default handler
