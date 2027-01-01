import { apiSucceeded, evoGet, extractMediaUrl, sanitizeErrorMessage } from '../core/evogb.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const inputUrl = String(text || m.quoted?.text || '').trim()
  if (!inputUrl || !/^https?:\/\//i.test(inputUrl)) {
    return m.reply(`⚠️ *Ingresa una URL válida (con http:// o https://).*\n📌 *Ejemplo:* ${usedPrefix + command} https://github.com`)
  }

  await m.react?.('📸').catch(() => {})

  try {
    const response = await evoGet('/tools/ssweb', {
      url: inputUrl,
      device: 'pc'
    }, { responseType: 'auto', timeout: 30_000 })

    const caption = `📸 *Captura de pantalla*\n• *Sitio:* ${inputUrl}\n• *Dispositivo:* PC`

    if (Buffer.isBuffer(response)) {
      if (!response.length) throw new Error('Evo devolvió una imagen vacía.')
      await conn.sendMessage(m.chat, { image: response, caption }, { quoted: m })
    } else {
      if (!apiSucceeded(response)) throw new Error('Evo no pudo tomar la captura.')
      const imageUrl = extractMediaUrl(response)
      if (!imageUrl) throw new Error('La API no devolvió una URL de imagen.')
      await conn.sendMessage(m.chat, { image: { url: imageUrl }, caption }, { quoted: m })
    }

    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[SSWEB]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ *No se pudo tomar la captura del sitio web.*')
  }
}

handler.help = ['ssweb <url>']
handler.tags = ['herramientas']
handler.command = ['ssweb']

export default handler
