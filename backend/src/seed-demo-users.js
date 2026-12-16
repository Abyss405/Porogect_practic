import './env.js'
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import pool, { initializeDatabase } from './db.js'

const demoUsers = [
  { name: 'Тестовый пользователь', email: 'demo.user@vrconcept.local', role: 'user' },
  { name: 'Тестовый автор', email: 'demo.author@vrconcept.local', role: 'author' },
  { name: 'Тестовый модератор', email: 'demo.moderator@vrconcept.local', role: 'moderator' },
  { name: 'Тестовый администратор', email: 'demo.admin@vrconcept.local', role: 'admin' },
]

if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEMO_USERS !== 'true') {
  console.error('Demo accounts are disabled. Set ENABLE_DEMO_USERS=true for a local development database.')
  process.exitCode = 1
} else {
  try {
    await initializeDatabase()
    const createdUsers = []

    for (const demoUser of demoUsers) {
      const password = randomBytes(18).toString('base64url')
      const passwordHash = await bcrypt.hash(password, 12)
      const { rows } = await pool.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [demoUser.name, demoUser.email, passwordHash, demoUser.role],
      )
      if (rows[0]) createdUsers.push({ ...demoUser, password })
    }

    if (createdUsers.length) {
      console.log('Demo accounts created. Save these temporary passwords; they are shown only once:')
      for (const user of createdUsers) {
        console.log(`${user.role.padEnd(10)} ${user.email}  ${user.password}`)
      }
    }

    const existingCount = demoUsers.length - createdUsers.length
    if (existingCount) {
      console.log(`${existingCount} demo account(s) already existed; their passwords and roles were not changed.`)
    }
  } catch (error) {
    console.error('Could not create demo accounts:', error.message)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}

if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEMO_USERS !== 'true') {
  await pool.end()
}
