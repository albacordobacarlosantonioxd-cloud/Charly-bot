import { apiSucceeded, evoGet, sanitizeErrorMessage } from '../core/evogb.js'

let handler = async (m, { text, usedPrefix, command }) => {
  const input = String(text || m.quoted?.text || '').trim()
  if (!input) {
    return m.reply(
      `⚠️ *Uso correcto:* ${usedPrefix + command} [idioma] <texto>\n` +
      `📌 *Ejemplo:* ${usedPrefix + command} en Hola cómo estás\n` +
      `_(Si omites el idioma, se traduce al español por defecto.)_`
    )
  }

  const parts = input.split(/\s+/)
  let lang = 'es'
  let content = input

  if (parts.length > 1 && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0])) {
    lang = parts[0].toLowerCase()
    content = parts.slice(1).join(' ')
  }

  await m.react?.('🌎').catch(() => {})

  try {
    const data = await evoGet('/tools/translate', {
      text: content,
      to: lang
    }, { includeApiKey: false })

    if (!apiSucceeded(data) || !data?.result) {
      throw new Error('La API no devolvió una traducción válida.')
    }

    const translated = typeof data.result === 'string'
      ? data.result
      : data.result?.text || data.result?.translation || JSON.stringify(data.result)

    await m.reply(`🌎 *Traducción (${lang})*\n\n• *Original:* ${content}\n• *Resultado:* ${translated}`)
    await m.react?.('✅').catch(() => {})
  } catch (error) {
    console.error('[TRANSLATE]', sanitizeErrorMessage(error))
    await m.react?.('❌').catch(() => {})
    return m.reply('❌ *No se pudo realizar la traducción.*')
  }
}

handler.help = ['translate [idioma] <texto>', 'trad [idioma] <texto>']
handler.tags = ['herramientas']
handler.command = ['translate', 'trad']

export default handler
