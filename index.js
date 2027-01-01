import cluster from 'node:cluster'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import chalk from 'chalk'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const WORKER_FILE = path.join(__dirname, 'core', 'start.js')
const WORKER_ARGS = process.argv.slice(2)

let isShuttingDown = false
let restartTimer = null

function startWorker() {
  cluster.setupPrimary({
    exec: WORKER_FILE,
    args: WORKER_ARGS,
    silent: false
  })

  const worker = cluster.fork()
  console.log(chalk.cyan(`[CLUSTER] Worker iniciado (PID: ${worker.process.pid})`))

  worker.on('message', (data) => {
    if (data === 'reset') {
      console.log(chalk.yellow('[CLUSTER] Solicitud de reinicio recibida desde worker...'))
      worker.kill('SIGTERM')
      scheduleRestart()
    } else if (data === 'uptime') {
      worker.send(process.uptime())
    }
  })

  worker.on('exit', (code, signal) => {
    console.log(
      chalk.gray(`[CLUSTER] Worker ${worker.process.pid} finalizó (code=${code}, signal=${signal || 'none'})`)
    )

    if (isShuttingDown) return

    if (code !== 0 && signal !== 'SIGTERM') {
      console.log(chalk.yellow('[CLUSTER] Reiniciando worker en 1 segundo...'))
      scheduleRestart()
    }
  })
}

function scheduleRestart(delayMs = 1000) {
  if (isShuttingDown || restartTimer) return
  restartTimer = setTimeout(() => {
    restartTimer = null
    if (!isShuttingDown) startWorker()
  }, delayMs)
}

function shutdown(signal) {
  if (isShuttingDown) return
  isShuttingDown = true
  if (restartTimer) {
    clearTimeout(restartTimer)
    restartTimer = null
  }
  console.log(chalk.red(`\n[CLUSTER] Señal ${signal} recibida. Cerrando workers...`))

  const activeWorkers = Object.values(cluster.workers || {}).filter(Boolean)
  if (!activeWorkers.length) {
    process.exit(0)
  }

  for (const worker of activeWorkers) {
    try {
      worker.kill('SIGTERM')
    } catch {}
  }

  setTimeout(() => process.exit(0), 3000).unref()
}

if (cluster.isPrimary) {
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  console.log(chalk.green.bold('🚀 Iniciando Charly-EvoBot...'))
  startWorker()
}
