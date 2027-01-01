import os from 'node:os'

let handler = async (m, { conn }) => {
  const start = Date.now()
  const sent = await conn.sendMessage(m.chat, { text: '🏓 Calculando latencia...' }, { quoted: m })
  const latency = Date.now() - start
  const uptimeSec = Math.floor(process.uptime())
  const hours = Math.floor(uptimeSec / 3600)
  const minutes = Math.floor((uptimeSec % 3600) / 60)
  const seconds = uptimeSec % 60
  const memMb = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)

  const reply = [
    `🏓 *Pong — ${global.botname}*`,
    `• *Latencia:* ${latency} ms`,
    `• *Activo:* ${hours}h ${minutes}m ${seconds}s`,
    `• *RAM (RSS):* ${memMb} MB`,
    `• *Plataforma:* ${os.platform()} (${os.arch()})`
  ].join('\n')

  await conn.sendMessage(m.chat, { text: reply, edit: sent.key }).catch(() => m.reply(reply))
}

handler.help = ['ping']
handler.tags = ['bot']
handler.command = ['ping', 'p']

export default handler
