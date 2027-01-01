let handler = async (m, { conn, usedPrefix }) => {
  const plugins = Object.values(global.plugins || {})
  const groups = new Map()

  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'function' || !plugin.help) continue
    const tags = Array.isArray(plugin.tags) && plugin.tags.length ? plugin.tags : ['otros']
    const helps = Array.isArray(plugin.help) ? plugin.help : [plugin.help]
    for (const tag of tags) {
      if (!groups.has(tag)) groups.set(tag, [])
      for (const h of helps) {
        if (!groups.get(tag).includes(h)) groups.get(tag).push(h)
      }
    }
  }

  const lines = [
    `╔════════════════════╗`,
    `║  *${global.botname}*`,
    `╚════════════════════╝`,
    `• *Prefijo:* \`${usedPrefix}\``,
    `• *Comandos activos:* ${plugins.filter((p) => p?.command).length}`,
    ''
  ]

  for (const [tag, cmds] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`📂 *${tag.toUpperCase()}*`)
    for (const cmd of cmds) {
      lines.push(`  ◦ ${usedPrefix}${cmd}`)
    }
    lines.push('')
  }

  await conn.sendMessage(m.chat, { text: lines.join('\n').trim() }, { quoted: m })
}

handler.help = ['menu', 'help']
handler.tags = ['main']
handler.command = ['menu', 'help']

export default handler
