import jwt from 'jsonwebtoken'
import pool from './db.js'

export const sessionCookieName = process.env.NODE_ENV === 'production' ? '__Host-vr_session' : 'vr_session'

const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/',
}

export function setSessionCookie(res, token) {
  res.cookie(sessionCookieName, token, { ...sessionCookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 })
}

export function clearSessionCookie(res) {
  res.clearCookie(sessionCookieName, sessionCookieOptions)
}

function getSessionToken(req) {
  const prefix = `${sessionCookieName}=`
  const cookie = req.get('cookie')?.split(';').map((item) => item.trim()).find((item) => item.startsWith(prefix))
  return cookie?.slice(prefix.length)
}

export async function authenticate(req, res, next) {
  const token = getSessionToken(req)
  if (!token) return res.status(401).json({ error: 'Требуется авторизация.' })
  let claims
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET)
  } catch {
    clearSessionCookie(res)
    return res.status(401).json({ error: 'Сессия истекла. Войдите снова.' })
  }
  const { rows } = await pool.query(
    'SELECT id, name, email, role FROM users WHERE id = $1',
    [claims.id],
  )
  if (!rows[0]) {
    clearSessionCookie(res)
    return res.status(401).json({ error: 'Пользователь не найден.' })
  }
  req.user = rows[0]
  next()
}

export function allow(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Недостаточно прав для этого действия.' })
    }
    next()
  }
}

export function createToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '7d' },
  )
}
