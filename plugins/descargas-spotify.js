import { apiSucceeded, evoGet, extractMediaItem, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'
import {
  extractFirstSearchResult,
  extractSpotifyUrl,
  formatMediaDetails,
  getMediaDurationSeconds,
  getMediaThumbnail,
  normalizeSpotifyUrl,
  safeMediaFilename
} from '../core/downloaders.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || m.quoted?.text || '').trim()
  if (!query) {
    return m.reply(`⚠️ *Escribe una búsqueda o un enlace de Spotify.*\n📌 *Ejemplo:* ${usedPrefix + command} Mask Off`)
  }

  await m.react?.('⌛').catch(() => {})

  try {
    let trackUrl = normalizeSpotifyUrl(query)
    let searchItem = null

    if (!trackUrl) {
      const searchData = await evoGet('/search/spotify', { query })
      if (!apiSucceeded(searchData)) {
        await m.react?.('❌').catch(() => {})
        return m.reply('⚠️ No se encontraron resultados de Spotify.')
      }
      searchItem = extractFirstSearchResult(searchData)
      trackUrl = extractSpotifyUrl(searchItem)
      if (!trackUrl) {
        await m.react?.('❌').catch(() => {})
        return m.reply('⚠️ El primer resultado no incluyó un enlace válido de Spotify.')
      }
    }

    const dlData = await evoGet('/dl/spotify', { url: trackUrl })
    if (!apiSucceeded(dlData)) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ Evo no pudo descargar la canción de Spotify.')
    }

    const info = extractMediaItem(dlData)
    const audioUrl = extractMediaUrl(dlData)
    if (!audioUrl) {
      await m.react?.('❌').catch(() => {})
      return m.reply('⚠️ La API no devolvió un enlace de audio.')
    }

    const details = { ...(searchItem || {}), ...info }
    const caption = formatMediaDetails(details, 'Spotify')
    const imageUrl = getMediaThumbnail(details)

    if (imageUrl) {
      await conn.sendMessage(m.chat, { image: { url: imageUrl }, caption }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, { text: caption }, { quoted: m })
    }

    const title = safeMediaFilename(details.title || details.name, 'spotify-track')
    const seconds = getMediaDurationSeconds(details)
    await conn.sendMessage(m.chat, {
      audio: { url: audioUrl },
      mimetype: info.mimetype || info.mimeType || 'audio/mpeg',
      fileName: `${title}.mp3`,
      ...(seconds ? { seconds } : {})
    }, { quoted: m })

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    const msg = sanitizeErrorMessage(error)
    console.error('[SPOTIFY]', msg)
    await m.react?.('❌').catch(() => {})
    if (/Evo respondió con HTTP 5\d{2}/.test(msg)) {
      return m.reply(`⚠️ El servidor de Spotify de Evo está fallando (${msg}). Inténtalo más tarde.`)
    }
    return m.reply('❌ No se pudo completar la descarga de Spotify.')
  }
}

handler.help = ['spotify <búsqueda|url>']
handler.tags = ['descargas']
handler.command = ['spotify']

export default handler
