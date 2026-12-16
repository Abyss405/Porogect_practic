import './env.js'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const uploadDir = path.resolve(here, '..', 'uploads')
const databaseUrl = process.env.DATABASE_URL
const backupRoot = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : null

function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function runPgDump(outputFile) {
  const connection = new URL(databaseUrl)
  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol.')
  }
  const env = {
    ...process.env,
    PGPASSWORD: decodeURIComponent(connection.password),
  }
  connection.password = ''
  const args = [
    '--no-password',
    `--dbname=${connection.toString()}`,
    '--format=custom',
    `--file=${outputFile}`,
  ]
  return new Promise((resolve, reject) => {
    const processHandle = spawn(process.env.PG_DUMP_BIN || 'pg_dump', args, { env, stdio: ['ignore', 'ignore', 'inherit'] })
    processHandle.once('error', reject)
    processHandle.once('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`pg_dump exited with status ${code}.`))
    })
  })
}

if (!databaseUrl) throw new Error('DATABASE_URL must be configured before running backups.')
if (!backupRoot) throw new Error('BACKUP_DIR must point to a dedicated backup directory.')
if (isWithin(uploadDir, backupRoot) || isWithin(backupRoot, uploadDir)) {
  throw new Error('BACKUP_DIR must be separate from the uploaded-files directory.')
}

const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
const destination = path.join(backupRoot, timestamp)
await fs.mkdir(destination, { recursive: true })
await runPgDump(path.join(destination, 'vr_catalog.dump'))
await fs.cp(uploadDir, path.join(destination, 'uploads'), { recursive: true, errorOnExist: true })
console.log(`Database and uploads backed up to ${destination}`)
