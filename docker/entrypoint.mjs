import { spawn } from 'node:child_process'
import pg from 'pg'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const attempts = 30

for (let attempt = 1; attempt <= attempts; attempt += 1) {
  try {
    await pool.query('SELECT 1')
    await pool.end()
    break
  } catch (error) {
    if (attempt === attempts) {
      console.error(error.message)
      process.exit(1)
    }
    console.log(`Waiting for PostgreSQL (${attempt}/${attempts})...`)
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

const child = spawn(process.execPath, ['backend/src/index.js'], { stdio: 'inherit' })

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 1)
})
