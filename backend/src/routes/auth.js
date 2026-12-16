import { Router } from 'express'
import bcrypt from 'bcryptjs'
import pool from '../db.js'
import { clearSessionCookie, createToken, setSessionCookie } from '../auth.js'
import { isValidText } from '../utils/validation.js'

const router = Router()

router.post('/register', async (req, res) => {
  const { name, email, password, termsAccepted, personalDataConsent } = req.body ?? {}
  if (!isValidText(name, 100) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') ||
      typeof password !== 'string' || password.length < 10 || password.length > 128 ||
      termsAccepted !== true || personalDataConsent !== true) {
    return res.status(400).json({ error: 'Укажите имя, корректный email, пароль длиной от 10 до 128 символов и подтвердите оба обязательных согласия.' })
  }

  const passwordHash = await bcrypt.hash(password, 12)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, role',
      [name.trim(), email.toLowerCase(), passwordHash],
    )
    await client.query(
      `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
       VALUES ($1, 'pd_consent_accepted', 'user', $2, $3),
              ($1, 'terms_accepted', 'user', $2, $4)`,
      [rows[0].id, String(rows[0].id), JSON.stringify({
        policyVersion: process.env.PRIVACY_POLICY_VERSION || '1.0',
        ipAddress: req.ip,
      }), JSON.stringify({ agreementVersion: process.env.USER_AGREEMENT_VERSION || '1.0', ipAddress: req.ip })],
    )
    await client.query('COMMIT')
    setSessionCookie(res, createToken(rows[0]))
    res.status(201).json({ user: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    if (error.code === '23505') return res.status(409).json({ error: 'Этот email уже зарегистрирован.' })
    throw error
  } finally {
    client.release()
  }
})

router.post('/login', async (req, res) => {
  const { email, password } = req.body ?? {}
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Введите email и пароль.' })
  }
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()])
  const user = rows[0]
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Неверный email или пароль.' })
  }
  const publicUser = { id: user.id, name: user.name, email: user.email, role: user.role }
  setSessionCookie(res, createToken(publicUser))
  res.json({ user: publicUser })
})

router.post('/logout', (_req, res) => {
  clearSessionCookie(res)
  res.json({ message: 'Вы вышли из аккаунта.' })
})

export default router
