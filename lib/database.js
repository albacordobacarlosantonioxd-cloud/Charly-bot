import fs from 'node:fs/promises'
import path from 'node:path'

const DEFAULT_DB_FILE = './src/database/database.json'

function createDefaultData() {
  return {
    users: {},
    chats: {},
    settings: {},
    stats: {}
  }
}

export class JsonDatabase {
  constructor(file = DEFAULT_DB_FILE) {
    this.file = path.resolve(file)
    this.data = createDefaultData()
    this._queue = Promise.resolve()
    this._loaded = false
  }

  async read() {
    try {
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      const content = await fs.readFile(this.file, 'utf8')
      const parsed = content.trim() ? JSON.parse(content) : {}
      this.data = {
        ...createDefaultData(),
        ...(parsed && typeof parsed === 'object' ? parsed : {})
      }
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.data = createDefaultData()
        await this.write()
      } else {
        console.error('[DB] Error leyendo base de datos, usando estructura por defecto:', error?.message || error)
        this.data = createDefaultData()
      }
    }
    this._loaded = true
    return this.data
  }

  write() {
    const task = this._queue.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      const tempFile = `${this.file}.${process.pid}.${Date.now()}.tmp`
      const payload = JSON.stringify(this.data, null, 2)
      try {
        await fs.writeFile(tempFile, payload, 'utf8')
        await fs.rename(tempFile, this.file)
      } catch (error) {
        await fs.rm(tempFile, { force: true }).catch(() => {})
        throw error
      }
    })

    // Mantener la cola viva aunque falle una escritura puntual
    this._queue = task.catch((error) => {
      console.error('[DB] Error escribiendo base de datos:', error?.message || error)
    })

    return task
  }

  async save() {
    return this.write()
  }
}

export const db = new JsonDatabase(DEFAULT_DB_FILE)
export default db
