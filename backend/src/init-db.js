import './env.js'
import { initializeDatabase } from './db.js'
import pool from './db.js'

try {
  await initializeDatabase()
  console.log('Database schema initialized and catalog seeded.')
} catch (error) {
  console.error('Database initialization failed:', error.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
