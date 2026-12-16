import './env.js'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import path from 'node:path'
import fs from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pool, { initializeDatabase } from './db.js'
import { allow, authenticate } from './auth.js'
import authRouter from './routes/auth.js'
import { isValidText } from './utils/validation.js'

const app = express()
const port = Number(process.env.PORT || 4000)
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0)
const clientOrigin = new URL(process.env.CLIENT_ORIGIN || 'http://localhost:5173').origin
const here = path.dirname(fileURLToPath(import.meta.url))
const uploadDir = path.resolve(here, '..', 'uploads')
const previewDir = path.join(uploadDir, 'previews')
const coverDir = path.join(uploadDir, 'covers')
const rolesWithProjectAccess = ['author', 'moderator', 'admin']
const modelFileExtensions = new Set(['.zip', '.7z', '.rar', '.glb', '.gltf', '.fbx', '.obj', '.blend', '.stl', '.usd', '.usdz', '.m3d', '.a3d', '.step', '.iges'])
const modelFormats = new Set(['GLB', 'GLTF', 'FBX', 'OBJ', 'BLEND', 'STL', 'USD', 'USDZ', 'ZIP', '7Z', 'RAR', 'M3D', 'A3D', 'STEP', 'IGES'])
const modelMimeTypes = new Set([
  'application/octet-stream', 'application/zip', 'application/x-7z-compressed',
  'application/x-rar-compressed', 'application/vnd.rar', 'model/gltf-binary',
  'model/gltf+json', 'application/gltf-buffer', 'model/step', 'application/step',
  'application/x-step', 'application/iges', 'model/iges', 'application/x-iges',
  'application/vnd.kompas-3d', 'application/x-kompas-3d',
  'text/plain',
])
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp'])
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be set to at least 32 characters.')
}
if (process.env.NODE_ENV === 'production' && !process.env.CLIENT_ORIGIN) {
  throw new Error('CLIENT_ORIGIN must be set in production for cookie and CSRF protection.')
}
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
  throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 5.')
}
app.set('trust proxy', trustProxyHops)

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'img-src': ["'self'", 'data:', 'blob:'],
      'style-src': ["'self'", "'unsafe-inline'"],
    },
  },
}))
app.use(cors({ origin: clientOrigin, credentials: true }))
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.get('origin') !== clientOrigin) {
    return res.status(403).json({ error: 'Запрос отклонён: источник не разрешён.' })
  }
  next()
})
app.use(express.json({ limit: '1mb' }))
app.use((req, _res, next) => {
  req.url = req.url.replace(/^\/api\/v1(?=\/|\?|$)/, '/api')
  next()
})
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }))

const fileUpload = multer({
  dest: uploadDir,
  limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!modelFileExtensions.has(path.extname(file.originalname).toLowerCase()) ||
        !modelMimeTypes.has(file.mimetype.toLowerCase())) {
      return callback(new Error('Формат файла или MIME-тип не поддерживается. Допустимы ZIP, 7Z, RAR, GLB, GLTF, FBX, OBJ, BLEND, STL, USD, USDZ, M3D, A3D, STEP и IGES.'))
    }
    callback(null, true)
  },
})
const previewUpload = multer({
  dest: previewDir,
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (path.extname(file.originalname).toLowerCase() !== '.glb') {
      return callback(new Error('Для 3D-превью загрузите GLB-файл размером до 100 МБ.'))
    }
    callback(null, true)
  },
})
const coverUpload = multer({
  dest: coverDir,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase()
    const supportedType = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)
    if (!imageExtensions.has(extension) || !supportedType) {
      return callback(new Error('Обложка должна быть изображением JPG, PNG или WebP размером до 10 МБ.'))
    }
    callback(null, true)
  },
})

const projectSelect = `
  SELECT p.*,
    COALESCE(r.average_rating, 0)::float AS average_rating,
    COALESCE(r.reviews_count, 0)::int AS reviews_count
  FROM projects p
  LEFT JOIN (
    SELECT project_id, AVG(rating) AS average_rating, COUNT(*) AS reviews_count
    FROM reviews GROUP BY project_id
  ) r ON r.project_id = p.id`

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

async function writeAudit(actorId, action, entityType, entityId, details = {}) {
  await pool.query(
    'INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details) VALUES ($1,$2,$3,$4,$5)',
    [actorId || null, action, entityType, String(entityId), JSON.stringify(details)],
  )
}

async function getCurrentLicense(project, client = pool) {
  const slug = project.license_template_id
    ? null
    : Number(project.price) > 0 ? 'standard-paid' : 'free-attribution'
  const { rows } = await client.query(
    `SELECT lv.id AS license_version_id, lv.version_number, lv.body, lv.sha256,
            lt.id AS template_id, lt.slug, lt.name, lt.summary, lt.attribution_required,
            lt.commercial_use
     FROM license_templates lt
     JOIN license_versions lv ON lv.template_id = lt.id
     WHERE lt.id = COALESCE($1, (SELECT id FROM license_templates WHERE slug = $2))
     ORDER BY lv.version_number DESC LIMIT 1`,
    [project.license_template_id || null, slug],
  )
  return rows[0] || null
}

async function latestModelVersion(projectId, client = pool) {
  const { rows } = await client.query(
    `SELECT id, version_number, file_path, original_name, file_size, sha256, status
     FROM model_versions WHERE project_id = $1 ORDER BY version_number DESC LIMIT 1`,
    [projectId],
  )
  return rows[0] || null
}

function getImageType(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

function getModelFormat(originalName) {
  return path.extname(originalName).slice(1).toUpperCase()
}

function normalizeDownloadName(value) {
  if (typeof value !== 'string') return ''
  return value.normalize('NFKC').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, ' ').slice(0, 80)
}

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1')
  res.json({ status: 'ok' })
})

app.get('/', async (_req, res, next) => {
  if (process.env.NODE_ENV === 'production') return next()
  await pool.query('SELECT 1')
  res.json({
    name: 'VR Concept Catalog API',
    status: 'ok',
    clientUrl: 'http://localhost:5173',
    healthUrl: '/api/health',
    apiBaseUrl: '/api',
  })
})

app.get('/api/licenses', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (lt.id) lt.slug, lt.name, lt.summary, lt.attribution_required,
       lt.commercial_use, lv.id AS version_id, lv.version_number, lv.body, lv.sha256
     FROM license_templates lt JOIN license_versions lv ON lv.template_id = lt.id
     WHERE lt.active = TRUE ORDER BY lt.id, lv.version_number DESC`,
  )
  res.json({ licenses: rows })
})

app.post('/api/author-applications', authenticate, async (req, res) => {
  const { portfolioUrl = '', message } = req.body ?? {}
  if (['author', 'moderator', 'admin'].includes(req.user.role)) {
    return res.status(409).json({ error: 'У вашей учётной записи уже есть права публикации.' })
  }
  if (!isValidText(message, 3000) || (portfolioUrl && (
    typeof portfolioUrl !== 'string' || portfolioUrl.length > 2000 ||
    !/^https:\/\/[^\s]+$/i.test(portfolioUrl)
  ))) {
    return res.status(400).json({ error: 'Укажите краткое описание опыта и корректную HTTPS-ссылку на портфолио.' })
  }
  let rows
  try {
    ({ rows } = await pool.query(
      `INSERT INTO author_applications (user_id, portfolio_url, message)
       VALUES ($1,$2,$3) RETURNING id, status, created_at`,
      [req.user.id, portfolioUrl, message.trim()],
    ))
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'У вас уже есть заявка на рассмотрении.' })
    throw error
  }
  await writeAudit(req.user.id, 'author_application_submitted', 'author_application', rows[0].id)
  res.status(201).json({ application: rows[0] })
})

app.get('/api/admin/author-applications', authenticate, allow('admin'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT a.id, a.user_id, a.portfolio_url, a.message, a.status, a.reviewer_comment, a.created_at,
       u.name, u.email
     FROM author_applications a JOIN users u ON u.id = a.user_id
     WHERE a.status IN ('pending','more_info') ORDER BY a.created_at`,
  )
  res.json({ applications: rows })
})

app.patch('/api/admin/author-applications/:id', authenticate, allow('admin'), async (req, res) => {
  const { status, comment = '' } = req.body ?? {}
  if (!['approved', 'rejected', 'more_info'].includes(status) || !isValidText(comment, 1500)) {
    return res.status(400).json({ error: 'Выберите решение и укажите пояснение.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `UPDATE author_applications SET status = $1, reviewer_id = $2, reviewer_comment = $3, reviewed_at = NOW()
       WHERE id = $4 AND status IN ('pending','more_info') RETURNING id, user_id, status`,
      [status, req.user.id, comment.trim(), req.params.id],
    )
    if (!rows[0]) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Заявка не найдена или уже рассмотрена.' })
    }
    if (status === 'approved') {
      await client.query("UPDATE users SET role = 'author' WHERE id = $1", [rows[0].user_id])
    }
    await client.query(
      'INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details) VALUES ($1,$2,$3,$4,$5)',
      [req.user.id, `author_application_${status}`, 'author_application', String(rows[0].id), JSON.stringify({ comment: comment.trim() })],
    )
    await client.query('COMMIT')
    res.json({ application: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.use('/api/auth', authRouter)

app.get('/api/projects', async (req, res) => {
  const { search = '', industry, type, platform, price, sort = 'relevance', format, license, pbr, animation, os, mode } = req.query
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1)
  const limit = Math.min(60, Math.max(1, Number.parseInt(req.query.limit, 10) || 24))
  const where = ["p.status = 'published'"]
  const values = []
  const addFilter = (sql, value) => {
    values.push(value)
    where.push(sql.replaceAll('?', `$${values.length}`))
  }
  const hasSearch = typeof search === 'string' && Boolean(search.trim())
  if (hasSearch) {
    values.push(search.trim())
    const param = `$${values.length}`
    where.push(`(to_tsvector('russian', p.title || ' ' || p.summary || ' ' || p.description || ' ' || p.author_name) @@ plainto_tsquery('russian', ${param}) OR p.title ILIKE '%' || ${param} || '%' OR p.author_name ILIKE '%' || ${param} || '%' OR array_to_string(p.tags, ' ') ILIKE '%' || ${param} || '%')`)
  }
  for (const [field, value] of [['industry', industry], ['project_type', type], ['platform', platform]]) {
    if (typeof value === 'string' && value) addFilter(`p.${field} = ?`, value)
  }
  if (typeof format === 'string' && format) addFilter('p.model_format = ?', format.toUpperCase())
  const osKeys = { astra: 'astraLinux', alt: 'altLinux', red: 'redOs' }
  const modeKeys = { vr: 'vrMode', fps: 'fpsMode', nettledesk: 'nettleDesk' }
  if (typeof os === 'string' && osKeys[os]) where.push(`p.compatibility->>'${osKeys[os]}' IS NOT NULL AND p.compatibility->>'${osKeys[os]}' <> ''`)
  if (typeof mode === 'string' && modeKeys[mode]) where.push(`p.compatibility->>'${modeKeys[mode]}' IS NOT NULL AND p.compatibility->>'${modeKeys[mode]}' <> ''`)
  if (typeof license === 'string' && license) addFilter(
    `COALESCE((SELECT slug FROM license_templates WHERE id = p.license_template_id), CASE WHEN p.price = 0 THEN 'free-attribution' ELSE 'standard-paid' END) = ?`,
    license,
  )
  if (pbr === 'true') where.push('p.has_pbr = TRUE')
  if (animation === 'true') where.push('p.has_animation = TRUE')
  for (const [key, operator] of [['minPolygons', '>='], ['maxPolygons', '<=']]) {
    const value = req.query[key]
    if (typeof value === 'string' && /^\d+$/.test(value)) addFilter(`p.polygon_count ${operator} ?`, Number(value))
  }
  if (price === 'free') where.push('p.price = 0')
  if (price === 'paid') where.push('p.price > 0')
  const orderBy = {
    new: 'p.created_at DESC',
    old: 'p.created_at ASC',
    popular: 'p.downloads_count DESC, p.created_at DESC',
    title: 'p.title ASC',
    price: 'p.price ASC, p.title ASC',
    downloads: 'p.downloads_count DESC, p.created_at DESC',
    relevance: hasSearch ? `ts_rank(to_tsvector('russian', p.title || ' ' || p.summary || ' ' || p.description || ' ' || p.author_name), plainto_tsquery('russian', $1)) DESC, p.created_at DESC` : 'p.created_at DESC',
  }[sort] || 'p.created_at DESC'
  const count = await pool.query(`SELECT COUNT(*)::int AS total FROM projects p WHERE ${where.join(' AND ')}`, values)
  const paginationValues = [...values, limit, (page - 1) * limit]
  const { rows } = await pool.query(
    `${projectSelect} WHERE ${where.join(' AND ')} ORDER BY ${orderBy} LIMIT $${paginationValues.length - 1} OFFSET $${paginationValues.length}`,
    paginationValues,
  )
  const stats = await pool.query(
    "SELECT COUNT(*)::int AS projects, COUNT(DISTINCT industry)::int AS industries FROM projects WHERE status = 'published'",
  )
  res.json({
    projects: rows,
    stats: stats.rows[0],
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  })
})

app.get('/api/projects/:slug', async (req, res) => {
  const { rows } = await pool.query(`${projectSelect} WHERE p.slug = $1 AND p.status = 'published'`, [req.params.slug])
  if (!rows[0]) return res.status(404).json({ error: 'Проект не найден.' })
  await pool.query('UPDATE projects SET views_count = views_count + 1 WHERE id = $1', [rows[0].id])
  const related = await pool.query(
    `${projectSelect} WHERE p.status = 'published' AND p.id <> $1 AND p.industry = $2 ORDER BY p.downloads_count DESC LIMIT 3`,
    [rows[0].id, rows[0].industry],
  )
  const [license, version, reviews, downloadFiles] = await Promise.all([
    getCurrentLicense(rows[0]),
    latestModelVersion(rows[0].id),
    pool.query(
      `SELECT r.rating, r.body, r.created_at, u.name FROM reviews r
       JOIN users u ON u.id = r.user_id WHERE r.project_id = $1 ORDER BY r.created_at DESC LIMIT 20`,
      [rows[0].id],
    ),
    pool.query(
      `SELECT id, format, file_size, original_name
       FROM model_version_files WHERE model_version_id = (
         SELECT id FROM model_versions WHERE project_id = $1 ORDER BY version_number DESC LIMIT 1
       ) AND status = 'approved' ORDER BY format`,
      [rows[0].id],
    ),
  ])
  res.json({ project: rows[0], related: related.rows, license, latestVersion: version && {
    id: version.id, version_number: version.version_number, original_name: version.original_name,
    file_size: version.file_size, sha256: version.sha256, status: version.status,
  }, reviews: reviews.rows, downloadFiles: downloadFiles.rows })
})

app.get('/api/authors/:id', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.bio, COUNT(p.id)::int AS projects_count
     FROM users u LEFT JOIN projects p ON p.author_id = u.id AND p.status = 'published'
     WHERE u.id = $1 GROUP BY u.id`,
    [req.params.id],
  )
  if (!rows[0]) return res.status(404).json({ error: 'Автор не найден.' })
  const projects = await pool.query(`${projectSelect} WHERE p.author_id = $1 AND p.status = 'published'`, [req.params.id])
  res.json({ author: rows[0], projects: projects.rows })
})

app.post('/api/projects', authenticate, allow(...rolesWithProjectAccess), async (req, res) => {
  const {
    title, summary, description, industry, projectType, platform, price, licenseSlug,
    requirements, compatibility, modelFormat, tags, vertexCount, polygonCount, textureCount, hasPbr, hasUv,
    hasAnimation, hasRig, isVrOptimized, contents, attribution, aiDisclosure, rightsConfirmed,
    demoUrl, ageRating, allowDonation,
  } = req.body ?? {}
  if (!isValidText(title, 150) || !isValidText(summary, 300) || !isValidText(description, 5000) ||
      ![industry, projectType, platform].every((item) => isValidText(item, 100)) ||
      typeof price !== 'number' || !Number.isInteger(price) || price < 0 || price > 100000000 ||
      rightsConfirmed !== true ||
      (ageRating !== undefined && !['0+', '6+', '12+', '16+', '18+'].includes(ageRating)) ||
      (demoUrl !== undefined && typeof demoUrl !== 'string') ||
      !modelFormats.has(modelFormat)) {
    return res.status(400).json({ error: 'Проверьте обязательные поля, формат модели и подтверждение прав на материалы.' })
  }
  const validCount = (value) => value === '' || value === null || value === undefined ||
    (Number.isSafeInteger(Number(value)) && Number(value) >= 0)
  const nullableCount = (value) => value === '' || value === null || value === undefined ? null : Number(value)
  if (![vertexCount, polygonCount, textureCount].every(validCount)) {
    return res.status(400).json({ error: 'Количество вершин, полигонов и текстур должно быть неотрицательным целым числом.' })
  }
  const templateSlug = isValidText(licenseSlug, 100) ? licenseSlug : price === 0 ? 'free-attribution' : 'standard-paid'
  const template = await pool.query('SELECT id, name, commercial_use, attribution_required FROM license_templates WHERE slug = $1 AND active = TRUE', [templateSlug])
  if (!template.rows[0]) return res.status(400).json({ error: 'Выберите действующую лицензию.' })
  if (template.rows[0].attribution_required && !isValidText(attribution, 1000)) {
    return res.status(400).json({ error: 'Для выбранной лицензии обязательно укажите автора или источник.' })
  }
  if (price > 0 && !template.rows[0].commercial_use) {
    return res.status(400).json({ error: 'Выбранная лицензия не разрешает коммерческое использование и не подходит для платной модели.' })
  }
  const slug = `${title.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60)}-${randomUUID().slice(0, 8)}`
  const { rows } = await pool.query(
    `INSERT INTO projects
      (slug, title, summary, description, industry, project_type, platform, author_id, author_name,
       cover_url, price, license, license_template_id, status, requirements, tags, model_format,
       vertex_count, polygon_count, texture_count, has_pbr, has_uv, has_animation, has_rig,
       is_vr_optimized, compatibility, contents, attribution, ai_disclosure, rights_confirmed,
       demo_url, age_rating, allow_donation)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33)
     RETURNING id, slug, title, status`,
    [slug, title.trim(), summary.trim(), description.trim(), industry, projectType, platform, req.user.id, req.user.name,
      '/images/cover-default.svg',
      price, template.rows[0].name, template.rows[0].id,
      'pending', requirements && typeof requirements === 'object' && !Array.isArray(requirements) ? JSON.stringify(requirements) : '{}',
      Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim().slice(0, 40)).filter(Boolean).slice(0, 30) : [],
      modelFormat, nullableCount(vertexCount),
      nullableCount(polygonCount),
      nullableCount(textureCount),
      hasPbr === true, hasUv === true, hasAnimation === true,
      hasRig === true, isVrOptimized === true,
      compatibility && typeof compatibility === 'object' && !Array.isArray(compatibility)
        ? JSON.stringify(Object.fromEntries(
          ['blender', 'unity', 'vrConcept', 'astraLinux', 'altLinux', 'redOs', 'vrMode', 'fpsMode', 'nettleDesk']
            .filter((name) => compatibility[name] === true)
            .map((name) => [name, 'claimed']),
        ))
        : '{}',
      Array.isArray(contents) ? contents.filter((item) => typeof item === 'string').map((item) => item.trim().slice(0, 100)).filter(Boolean).slice(0, 30) : [],
      isValidText(attribution, 1000) ? attribution.trim() : '',
      isValidText(aiDisclosure, 1000) ? aiDisclosure.trim() : '',
      true,
      typeof demoUrl === 'string' ? demoUrl.trim().slice(0, 2000) : '',
      ['0+', '6+', '12+', '16+', '18+'].includes(ageRating) ? ageRating : '0+',
      allowDonation === true && price === 0],
  )
  await writeAudit(req.user.id, 'model_created', 'project', rows[0].id, { status: rows[0].status })
  res.status(201).json({ project: rows[0] })
})

app.post('/api/projects/:id/reviews', authenticate, async (req, res) => {
  const rating = Number(req.body?.rating)
  const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 1500) : ''
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Оценка должна быть от 1 до 5.' })
  }
  const project = await pool.query("SELECT id FROM projects WHERE id = $1 AND status = 'published'", [req.params.id])
  if (!project.rows[0]) return res.status(404).json({ error: 'Проект не найден.' })
  const { rows } = await pool.query(
    `INSERT INTO reviews (user_id, project_id, rating, body) VALUES ($1,$2,$3,$4)
     ON CONFLICT (user_id, project_id) DO UPDATE SET rating = EXCLUDED.rating, body = EXCLUDED.body
     RETURNING id, rating, body, created_at`,
    [req.user.id, req.params.id, rating, body],
  )
  res.status(201).json({ review: rows[0] })
})

app.post('/api/projects/:id/purchase', authenticate, async (req, res) => {
  if (req.body?.acceptLicense !== true) return res.status(400).json({ error: 'Для продолжения подтвердите принятие лицензии.' })
  const { amount, requestId } = req.body
  if (!Number.isInteger(amount) || amount < 1 || amount > 100000000 ||
      typeof requestId !== 'string' || !uuidPattern.test(requestId)) {
    return res.status(400).json({ error: 'Укажите сумму тестовой покупки и уникальный идентификатор заказа.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [requestId])
    const duplicate = await client.query('SELECT id, user_id, project_id, amount, created_at FROM purchases WHERE request_id = $1', [requestId])
    if (duplicate.rows[0]) {
      const previous = duplicate.rows[0]
      if (previous.user_id !== req.user.id || previous.project_id !== Number(req.params.id)) {
        await client.query('ROLLBACK')
        return res.status(409).json({ error: 'Идентификатор заказа уже использован.' })
      }
      await client.query('COMMIT')
      return res.status(200).json({ purchase: previous, message: 'Тестовая покупка уже оформлена. Реальной оплаты не было.' })
    }
    const { rows } = await client.query("SELECT * FROM projects WHERE id = $1 AND status = 'published' FOR SHARE", [req.params.id])
    const project = rows[0]
    if (!project) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Проект не найден.' })
    }
    if (Number(project.price) === 0) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Тестовая покупка доступна только для платных моделей.' })
    }
    if (Number(project.price) > 0 && amount !== Number(project.price)) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Сумма должна совпадать с ценой модели.' })
    }
    const version = await latestModelVersion(project.id, client)
    if (!version || version.status !== 'approved') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Файл модели ещё не прошёл проверку.' })
    }
    const license = await getCurrentLicense(project, client)
    if (!license) throw new Error('Для проекта не настроена версия лицензии.')
    if (Number(project.price) > 0) {
      const existing = await client.query(
        'SELECT id FROM entitlements WHERE user_id = $1 AND project_id = $2 AND model_version_id = $3',
        [req.user.id, project.id, version.id],
      )
      if (existing.rows[0]) {
        await client.query('ROLLBACK')
        return res.status(409).json({ error: 'Эта версия уже есть в вашей библиотеке.' })
      }
    }
    const acceptance = await client.query(
      `INSERT INTO license_acceptances
        (user_id, project_id, model_version_id, license_version_id, license_sha256, acceptance_source)
       VALUES ($1,$2,$3,$4,$5,'demo_purchase') RETURNING id`,
      [req.user.id, project.id, version.id, license.license_version_id, license.sha256],
    )
    const paymentName = `Предоставление неисключительной лицензии на использование 3D-модели ${project.title}`
    const inserted = await client.query(
      `INSERT INTO purchases
        (user_id, project_id, status, amount, provider, request_id, license_acceptance_id,
         license_version_id, model_version_id, order_snapshot)
       VALUES ($1,$2,'paid',$3,'demo',$4,$5,$6,$7,$8)
       RETURNING id, status, amount, created_at`,
      [req.user.id, project.id, amount, requestId, acceptance.rows[0].id,
        license.license_version_id, version.id,
        JSON.stringify({
          price: project.price, currency: 'RUB', paymentName,
          licenseName: license.name, licenseVersion: license.version_number,
          licenseSha256: license.sha256, modelVersion: version.version_number,
        })],
    )
    await client.query(
      `INSERT INTO entitlements (user_id, project_id, model_version_id, license_acceptance_id, purchase_id)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id, project_id, model_version_id) DO NOTHING`,
      [req.user.id, project.id, version.id, acceptance.rows[0].id, inserted.rows[0].id],
    )
    await client.query(
      `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
       VALUES ($1,'demo_purchase_completed','project',$2,$3)`,
      [req.user.id, String(project.id), JSON.stringify({
        versionId: version.id, licenseVersionId: license.license_version_id,
        amount, paymentName, requestId,
      })],
    )
    await client.query('COMMIT')
    res.status(201).json({
      purchase: inserted.rows[0],
      message: `Тестовая покупка за ${amount} ₽ оформлена. Реальной оплаты не было.`,
    })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.post('/api/projects/:id/license', authenticate, async (req, res) => {
  if (req.body?.acceptLicense !== true) return res.status(400).json({ error: 'Для продолжения подтвердите принятие лицензии.' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query("SELECT * FROM projects WHERE id = $1 AND status = 'published' FOR SHARE", [req.params.id])
    const project = rows[0]
    if (!project) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Проект не найден.' })
    }
    if (Number(project.price) > 0) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Платную модель нужно оформить через покупку.' })
    }
    const version = await latestModelVersion(project.id, client)
    if (!version || version.status !== 'approved') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Файл модели ещё не прошёл проверку.' })
    }
    const license = await getCurrentLicense(project, client)
    if (!license) throw new Error('Для проекта не настроена версия лицензии.')
    const currentEntitlement = await client.query(
      'SELECT id FROM entitlements WHERE user_id = $1 AND project_id = $2 AND model_version_id = $3',
      [req.user.id, project.id, version.id],
    )
    if (currentEntitlement.rows[0]) {
      await client.query('COMMIT')
      return res.json({ entitlement: currentEntitlement.rows[0], message: 'Модель уже есть в вашей библиотеке.' })
    }
    const acceptance = await client.query(
      `INSERT INTO license_acceptances
        (user_id, project_id, model_version_id, license_version_id, license_sha256, acceptance_source)
       VALUES ($1,$2,$3,$4,$5,'free_download') RETURNING id, accepted_at`,
      [req.user.id, project.id, version.id, license.license_version_id, license.sha256],
    )
    const entitlement = await client.query(
      `INSERT INTO entitlements (user_id, project_id, model_version_id, license_acceptance_id)
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,
      [req.user.id, project.id, version.id, acceptance.rows[0].id],
    )
    await client.query(
      `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
       VALUES ($1,'free_license_accepted','project',$2,$3)`,
      [req.user.id, String(project.id), JSON.stringify({ versionId: version.id, licenseVersionId: license.license_version_id })],
    )
    const granted = entitlement.rows[0] || (await client.query(
      'SELECT id FROM entitlements WHERE user_id = $1 AND project_id = $2 AND model_version_id = $3',
      [req.user.id, project.id, version.id],
    )).rows[0]
    await client.query('COMMIT')
    res.status(201).json({ entitlement: granted, acceptedAt: acceptance.rows[0].accepted_at, message: 'Лицензия принята, модель добавлена в библиотеку.' })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.post('/api/projects/:id/download', authenticate, async (req, res) => {
  const { rows } = await pool.query("SELECT id, slug, status FROM projects WHERE id = $1 AND status = 'published'", [req.params.id])
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Проект не найден.' })
  const versionId = Number.isInteger(req.body?.versionId) ? req.body.versionId : null
  const version = versionId
    ? await pool.query('SELECT id FROM model_versions WHERE id = $1 AND project_id = $2', [versionId, project.id]).then((result) => result.rows[0])
    : await latestModelVersion(project.id)
  if (!version) return res.status(404).json({ error: 'Файл проекта пока не загружен.' })
  const entitlement = await pool.query(
    'SELECT id FROM entitlements WHERE user_id = $1 AND project_id = $2 AND model_version_id = $3',
    [req.user.id, project.id, version.id],
  )
  if (!entitlement.rows[0]) return res.status(403).json({ error: 'Сначала примите лицензию или оформите покупку.' })
  if (req.body?.fileId != null && !Number.isInteger(req.body.fileId)) {
    return res.status(400).json({ error: 'Выберите доступный формат файла.' })
  }
  const fileResult = await pool.query(
    `SELECT id, file_path, original_name, format, file_size
     FROM model_version_files WHERE model_version_id = $1 AND status = 'approved'
     ORDER BY CASE WHEN id = $2 THEN 0 ELSE 1 END, format`,
    [version.id, req.body?.fileId ?? null],
  )
  const selectedFile = Number.isInteger(req.body?.fileId)
    ? fileResult.rows.find((file) => file.id === req.body.fileId)
    : fileResult.rows[0]
  if (!selectedFile) return res.status(404).json({ error: 'Выбранный формат файла недоступен.' })
  const downloadName = normalizeDownloadName(req.body?.filename)
  if (!downloadName) return res.status(400).json({ error: 'Укажите имя файла: от 1 до 80 символов.' })
  const safePath = path.resolve(uploadDir, path.basename(selectedFile.file_path))
  if (!safePath.startsWith(`${uploadDir}${path.sep}`)) return res.status(404).json({ error: 'Файл недоступен.' })
  try {
    await fs.access(safePath)
  } catch {
    return res.status(404).json({ error: 'Файл проекта не найден.' })
  }
  const token = jwt.sign(
    { userId: req.user.id, projectId: project.id, versionId: version.id, fileId: selectedFile.id, downloadName: `${downloadName}.${selectedFile.format.toLowerCase()}` },
    process.env.JWT_SECRET,
    { expiresIn: '60s', audience: 'project-download' },
  )
  res.json({ downloadUrl: `/api/download/${token}` })
})

app.get('/api/projects/:id/download-options', authenticate, async (req, res) => {
  const versionId = Number(req.query.versionId)
  if (!Number.isInteger(versionId) || versionId < 1) {
    return res.status(400).json({ error: 'Не удалось определить версию модели.' })
  }
  const project = await pool.query(
    "SELECT id, title FROM projects WHERE id = $1 AND status = 'published'",
    [req.params.id],
  )
  if (!project.rows[0]) return res.status(404).json({ error: 'Проект не найден.' })
  const entitlement = await pool.query(
    'SELECT id FROM entitlements WHERE user_id = $1 AND project_id = $2 AND model_version_id = $3',
    [req.user.id, req.params.id, versionId],
  )
  if (!entitlement.rows[0]) return res.status(403).json({ error: 'Нет доступа к этой версии модели.' })
  const { rows } = await pool.query(
    `SELECT id, format, original_name, file_size FROM model_version_files
     WHERE model_version_id = $1 AND status = 'approved' ORDER BY format`,
    [versionId],
  )
  if (!rows.length) return res.status(404).json({ error: 'Для этой версии не загружены доступные файлы.' })
  res.json({ files: rows, title: project.rows[0].title })
})

app.get('/api/download/:token', async (req, res) => {
  let claims
  try {
    claims = jwt.verify(req.params.token, process.env.JWT_SECRET, { audience: 'project-download' })
  } catch {
    return res.status(401).json({ error: 'Ссылка для скачивания истекла. Запросите её ещё раз.' })
  }
  const { rows } = await pool.query(
    "SELECT id, slug FROM projects WHERE id = $1 AND status = 'published'",
    [claims.projectId],
  )
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Файл проекта не найден.' })
  const access = await pool.query(
    `SELECT mvf.file_path, mvf.original_name FROM model_versions mv
     JOIN entitlements e ON e.model_version_id = mv.id
     JOIN model_version_files mvf ON mvf.model_version_id = mv.id AND mvf.id = $4 AND mvf.status = 'approved'
     WHERE mv.id = $1 AND e.user_id = $2 AND e.project_id = $3`,
    [claims.versionId, claims.userId, project.id, claims.fileId],
  )
  if (!access.rows[0]) return res.status(403).json({ error: 'Нет доступа к этой версии модели.' })
  const safePath = path.resolve(uploadDir, path.basename(access.rows[0].file_path))
  if (!safePath.startsWith(`${uploadDir}${path.sep}`)) return res.status(404).json({ error: 'Файл недоступен.' })
  try {
    await fs.access(safePath)
  } catch {
    return res.status(404).json({ error: 'Файл проекта не найден.' })
  }
  await pool.query('INSERT INTO downloads (user_id, project_id) VALUES ($1,$2)', [claims.userId, project.id])
  await pool.query('UPDATE projects SET downloads_count = downloads_count + 1 WHERE id = $1', [project.id])
  if (process.env.USE_X_ACCEL_REDIRECT === 'true') {
    const downloadName = claims.downloadName || `${project.slug}${path.extname(access.rows[0].original_name)}`
    res.attachment(downloadName)
    res.setHeader('X-Accel-Redirect', `/protected-models/${path.basename(safePath)}`)
    return res.status(200).end()
  }
  res.download(safePath, claims.downloadName || `${project.slug}${path.extname(access.rows[0].original_name)}`, (error) => {
    if (error && !res.headersSent) res.status(500).end()
    else if (error) console.error(error)
  })
})

app.get('/api/me', authenticate, async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, email, role, bio, created_at FROM users WHERE id = $1', [req.user.id])
  if (!rows[0]) return res.status(401).json({ error: 'Пользователь не найден.' })
  const [downloads, purchases, authored, library, applications] = await Promise.all([
    pool.query(`SELECT d.created_at, p.id, p.slug, p.title, p.cover_url FROM downloads d
      JOIN projects p ON p.id = d.project_id WHERE d.user_id = $1 ORDER BY d.created_at DESC LIMIT 30`, [req.user.id]),
    pool.query(`SELECT t.id, t.created_at, t.amount, t.order_snapshot, p.id AS project_id, p.slug, p.title
      FROM purchases t JOIN projects p ON p.id = t.project_id
      WHERE t.user_id = $1 AND t.status = 'paid'
        AND (t.provider = 'demo' OR (
          t.provider = 'test_card'
          AND t.order_snapshot->>'price' = t.amount::text
          AND t.order_snapshot->>'price' <> '0'
        ))
      ORDER BY t.created_at DESC`, [req.user.id]),
    pool.query(`SELECT p.id, p.slug, p.title, p.status, p.downloads_count, p.views_count, p.preview_model_path,
      p.cover_url, p.model_format,
      (SELECT mv.id FROM model_versions mv WHERE mv.project_id = p.id ORDER BY mv.version_number DESC LIMIT 1) AS latest_version_id,
      (SELECT mv.version_number FROM model_versions mv WHERE mv.project_id = p.id ORDER BY mv.version_number DESC LIMIT 1) AS latest_version,
      (SELECT mr.comment FROM moderation_reviews mr WHERE mr.project_id = p.id ORDER BY mr.created_at DESC LIMIT 1) AS reviewer_comment
      FROM projects p WHERE p.author_id = $1 ORDER BY p.created_at DESC`, [req.user.id]),
    pool.query(`SELECT e.id AS entitlement_id, e.license_acceptance_id, p.id, e.project_id, e.model_version_id, e.created_at, p.slug, p.title, p.cover_url,
      mv.version_number, mv.original_name, mv.file_size, la.accepted_at, la.license_sha256,
      lv.version_number AS license_version, lv.body AS license_body, lt.name AS license_name, p.attribution
      FROM entitlements e JOIN projects p ON p.id = e.project_id
      JOIN model_versions mv ON mv.id = e.model_version_id
      JOIN license_acceptances la ON la.id = e.license_acceptance_id
      JOIN license_versions lv ON lv.id = la.license_version_id
      JOIN license_templates lt ON lt.id = lv.template_id
      WHERE e.user_id = $1 ORDER BY e.created_at DESC`, [req.user.id]),
    pool.query(`SELECT id, status, reviewer_comment, created_at FROM author_applications
      WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [req.user.id]),
  ])
  res.json({
    user: rows[0], downloads: downloads.rows, purchases: purchases.rows, projects: authored.rows,
    library: library.rows, authorApplication: applications.rows[0] || null,
  })
})

app.get('/api/me/license-acceptances/:id', authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.title, p.author_name, mv.version_number AS model_version, lv.version_number AS license_version,
      lt.name AS license_name, lv.body, la.license_sha256, la.accepted_at, la.acceptance_source
     FROM license_acceptances la
     JOIN projects p ON p.id = la.project_id
     LEFT JOIN model_versions mv ON mv.id = la.model_version_id
     JOIN license_versions lv ON lv.id = la.license_version_id
     JOIN license_templates lt ON lt.id = lv.template_id
     WHERE la.id = $1 AND la.user_id = $2`,
    [req.params.id, req.user.id],
  )
  if (!rows[0]) return res.status(404).json({ error: 'Подтверждение лицензии не найдено.' })
  const acceptance = rows[0]
  const document = [
    'VR Concept — подтверждение принятия лицензии',
    `Модель: ${acceptance.title}`,
    `Автор: ${acceptance.author_name}`,
    `Версия модели: ${acceptance.model_version ?? 'не указана'}`,
    `Лицензия: ${acceptance.license_name}, редакция ${acceptance.license_version}`,
    `SHA-256 редакции лицензии: ${acceptance.license_sha256}`,
    `Принято: ${new Date(acceptance.accepted_at).toISOString()}`,
    `Способ: ${acceptance.acceptance_source === 'demo_purchase' ? 'демонстрационная покупка' : 'бесплатное получение'}`,
    '',
    'Текст принятой редакции:',
    acceptance.body,
    '',
    'Это подтверждение фиксирует электронное согласие в демонстрационной системе и не является квалифицированной электронной подписью.',
  ].join('\n')
  res.type('text/plain').attachment(`license-acceptance-${req.params.id}.txt`).send(document)
})

app.get('/api/admin/projects', authenticate, allow('moderator', 'admin'), async (_req, res) => {
  const { rows } = await pool.query(
    `${projectSelect} WHERE p.status IN ('pending','draft','revisions') ORDER BY p.created_at ASC`,
  )
  res.json({ projects: rows })
})

app.get('/api/admin/reports', authenticate, allow('admin'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT
      (SELECT COUNT(*)::int FROM author_applications WHERE status IN ('pending','more_info')) AS author_applications,
      (SELECT COUNT(*)::int FROM projects WHERE status IN ('pending','revisions')) AS models_pending,
      (SELECT COUNT(*)::int FROM projects WHERE status = 'published') AS models_published,
      (SELECT COUNT(*)::int FROM downloads) AS downloads,
      (SELECT COUNT(*)::int FROM purchases WHERE status = 'paid' AND (
        provider = 'demo' OR (
          provider = 'test_card' AND order_snapshot->>'price' = amount::text AND order_snapshot->>'price' <> '0'
        )
      )) AS demo_purchases,
      (SELECT COALESCE(SUM(amount),0)::bigint FROM purchases WHERE status = 'paid' AND (
        provider = 'demo' OR (
          provider = 'test_card' AND order_snapshot->>'price' = amount::text AND order_snapshot->>'price' <> '0'
        )
      )) AS demo_purchase_volume,
      (SELECT COUNT(*)::int FROM complaints WHERE status IN ('received','reviewing')) AS complaints,
      (SELECT COALESCE(SUM(file_size),0)::bigint FROM model_versions) AS stored_bytes`,
  )
  res.json({ report: rows[0] })
})

app.post('/api/projects/:id/complaints', authenticate, async (req, res) => {
  const { reason, details } = req.body ?? {}
  if (!isValidText(reason, 120) || !isValidText(details, 3000)) {
    return res.status(400).json({ error: 'Укажите основание жалобы и подробности.' })
  }
  const project = await pool.query("SELECT id FROM projects WHERE id = $1 AND status = 'published'", [req.params.id])
  if (!project.rows[0]) return res.status(404).json({ error: 'Модель не найдена.' })
  const { rows } = await pool.query(
    `INSERT INTO complaints (project_id, reporter_id, email, reason, details)
     VALUES ($1,$2,$3,$4,$5) RETURNING id, status, created_at`,
    [project.rows[0].id, req.user.id, req.user.email, reason.trim(), details.trim()],
  )
  await writeAudit(req.user.id, 'complaint_submitted', 'complaint', rows[0].id)
  res.status(201).json({ complaint: rows[0] })
})

app.get('/api/admin/complaints', authenticate, allow('moderator', 'admin'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT c.id, c.project_id, c.reason, c.details, c.status, c.created_at, c.email,
      p.title, u.name AS reporter_name
     FROM complaints c JOIN projects p ON p.id = c.project_id
     LEFT JOIN users u ON u.id = c.reporter_id
     WHERE c.status IN ('received','reviewing') ORDER BY c.created_at`,
  )
  res.json({ complaints: rows })
})

app.patch('/api/admin/complaints/:id', authenticate, allow('moderator', 'admin'), async (req, res) => {
  const { status, hideModel } = req.body ?? {}
  if (!['reviewing', 'resolved', 'rejected'].includes(status) || typeof hideModel !== 'undefined' && typeof hideModel !== 'boolean') {
    return res.status(400).json({ error: 'Недопустимое решение по жалобе.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const updated = await client.query(
      `UPDATE complaints SET status = $1, reviewer_id = $2,
       resolved_at = CASE WHEN $1 IN ('resolved','rejected') THEN NOW() ELSE NULL END
       WHERE id = $3 AND status IN ('received','reviewing') RETURNING id, project_id, status`,
      [status, req.user.id, req.params.id],
    )
    if (!updated.rows[0]) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Жалоба не найдена или уже рассмотрена.' })
    }
    if (hideModel === true) {
      await client.query("UPDATE projects SET status = 'hidden' WHERE id = $1", [updated.rows[0].project_id])
      await client.query(
        `INSERT INTO moderation_reviews (project_id, reviewer_id, decision, comment)
         VALUES ($1,$2,'hidden','Модель временно скрыта по жалобе.')`,
        [updated.rows[0].project_id, req.user.id],
      )
    }
    await client.query(
      `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
       VALUES ($1,'complaint_reviewed','complaint',$2,$3)`,
      [req.user.id, String(updated.rows[0].id), JSON.stringify({ status, hideModel: hideModel === true })],
    )
    await client.query('COMMIT')
    res.json({ complaint: updated.rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.get('/api/admin/users', authenticate, allow('admin'), async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : ''
  const { rows } = await pool.query(
    `SELECT id, name, email, role, created_at FROM users
     WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%')
     ORDER BY created_at DESC LIMIT 100`,
    [search],
  )
  res.json({ users: rows })
})

app.patch('/api/admin/projects/:id/status', authenticate, allow('moderator', 'admin'), async (req, res) => {
  const { status, comment = '' } = req.body ?? {}
  if (!['published', 'revisions', 'archived', 'hidden'].includes(status) ||
      typeof comment !== 'string' || comment.length > 1500 ||
      status === 'revisions' && !comment.trim()) {
    return res.status(400).json({ error: 'Выберите решение; для запроса исправлений укажите замечания.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const projectResult = await client.query('SELECT * FROM projects WHERE id = $1 FOR UPDATE', [req.params.id])
    const project = projectResult.rows[0]
    if (!project) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Проект не найден.' })
    }
    let version = null
    if (status === 'published') {
      version = await latestModelVersion(project.id, client)
      const license = await getCurrentLicense(project, client)
      if (!project.rights_confirmed || !project.preview_model_path || !version || !license) {
        await client.query('ROLLBACK')
        return res.status(409).json({ error: 'Нельзя опубликовать модель без подтверждения прав, проверенного превью, версии файла и лицензии.' })
      }
      if (!['pending', 'approved'].includes(version.status)) {
        await client.query('ROLLBACK')
        return res.status(409).json({ error: 'Последняя версия файла должна быть загружена и проверена.' })
      }
      try {
        await fs.access(path.resolve(uploadDir, path.basename(version.file_path)))
        await fs.access(path.join(previewDir, path.basename(project.preview_model_path)))
      } catch {
        await client.query('ROLLBACK')
        return res.status(409).json({ error: 'Не найден файл модели или её GLB-превью.' })
      }
    } else {
      version = await latestModelVersion(project.id, client)
    }
    const { rows } = await client.query(
      'UPDATE projects SET status = $1 WHERE id = $2 RETURNING id, title, status',
      [status, req.params.id],
    )
    if (status === 'published' && version) {
      await client.query("UPDATE model_versions SET status = 'superseded' WHERE project_id = $1 AND id <> $2 AND status = 'approved'", [project.id, version.id])
      await client.query("UPDATE model_versions SET status = 'approved' WHERE id = $1", [version.id])
      await client.query("UPDATE model_version_files SET status = 'approved' WHERE model_version_id = $1 AND status = 'pending'", [version.id])
    } else if (status === 'revisions' && version) {
      await client.query("UPDATE model_versions SET status = 'rejected' WHERE id = $1", [version.id])
      await client.query("UPDATE model_version_files SET status = 'rejected' WHERE model_version_id = $1 AND status = 'pending'", [version.id])
    }
    await client.query(
      `INSERT INTO moderation_reviews (project_id, model_version_id, reviewer_id, decision, comment)
       VALUES ($1,$2,$3,$4,$5)`,
      [project.id, version?.id || null, req.user.id, status, comment.trim()],
    )
    await client.query(
      `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
       VALUES ($1,'model_moderated','project',$2,$3)`,
      [req.user.id, String(project.id), JSON.stringify({ status, comment: comment.trim(), versionId: version?.id || null })],
    )
    await client.query('COMMIT')
    res.json({ project: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

app.put('/api/projects/:id/file', authenticate, allow(...rolesWithProjectAccess), async (req, res, next) => {
  const { rows } = await pool.query('SELECT id, author_id, status, model_format FROM projects WHERE id = $1', [req.params.id])
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Проект не найден.' })
  if (!['moderator', 'admin'].includes(req.user.role) && project.author_id !== req.user.id) {
    return res.status(403).json({ error: 'Можно загружать файлы только своих проектов.' })
  }
  req.project = project
  next()
}, fileUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Выберите файл проекта.' })
  if (getModelFormat(req.file.originalname) !== req.project.model_format) {
    await fs.unlink(req.file.path)
    return res.status(400).json({ error: `Выберите файл формата ${req.project.model_format}, указанного в карточке модели.` })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [req.project.id])
    const hash = await hashFile(req.file.path)
    const { rows } = await client.query(
      `INSERT INTO model_versions (project_id, version_number, file_path, original_name, file_size, sha256)
       SELECT $1, COALESCE(MAX(version_number), 0) + 1, $2, $3, $4, $5
       FROM model_versions WHERE project_id = $1 RETURNING id, version_number`,
      [req.project.id, path.basename(req.file.path), req.file.originalname, req.file.size, hash],
    )
    await client.query(
      `UPDATE projects SET status = CASE WHEN status = 'revisions' THEN 'revisions' ELSE 'pending' END
       WHERE id = $1`,
      [req.project.id],
    )
    await client.query(
      `INSERT INTO model_version_files (model_version_id, format, file_path, original_name, file_size, sha256)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [rows[0].id, getModelFormat(req.file.originalname), path.basename(req.file.path), req.file.originalname, req.file.size, hash],
    )
    await client.query(
      `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
       VALUES ($1,'model_version_uploaded','project',$2,$3)`,
      [req.user.id, String(req.project.id), JSON.stringify({ versionId: rows[0].id, versionNumber: rows[0].version_number, sha256: hash })],
    )
    await client.query('COMMIT')
    res.status(201).json({ message: `Версия ${rows[0].version_number} загружена и отправлена на модерацию.`, version: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    await fs.unlink(req.file.path).catch((cleanupError) => console.error(cleanupError))
    throw error
  } finally {
    client.release()
  }
})

app.post('/api/projects/:id/versions/:versionId/files', authenticate, allow(...rolesWithProjectAccess), async (req, res, next) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.author_id, p.status, mv.status AS version_status
     FROM projects p JOIN model_versions mv ON mv.project_id = p.id
     WHERE p.id = $1 AND mv.id = $2
       AND mv.version_number = (SELECT MAX(version_number) FROM model_versions WHERE project_id = p.id)`,
    [req.params.id, req.params.versionId],
  )
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Последняя версия модели не найдена.' })
  if (!['moderator', 'admin'].includes(req.user.role) && project.author_id !== req.user.id) {
    return res.status(403).json({ error: 'Можно загружать файлы только своих моделей.' })
  }
  if (!['pending', 'revisions'].includes(project.status) || project.version_status !== 'pending') {
    return res.status(409).json({ error: 'Дополнительные форматы можно добавить к версии, ожидающей проверки. Для опубликованной модели загрузите новую версию.' })
  }
  req.project = project
  next()
}, fileUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Выберите файл для нового формата.' })
  const format = getModelFormat(req.file.originalname)
  if (!modelFormats.has(format)) {
    await fs.unlink(req.file.path)
    return res.status(400).json({ error: 'Формат файла не поддерживается.' })
  }
  try {
    const version = await latestModelVersion(req.project.id)
    const hash = await hashFile(req.file.path)
    const { rows } = await pool.query(
      `INSERT INTO model_version_files (model_version_id, format, file_path, original_name, file_size, sha256)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, format, original_name, file_size, status`,
      [version.id, format, path.basename(req.file.path), req.file.originalname, req.file.size, hash],
    )
    await writeAudit(req.user.id, 'model_format_uploaded', 'project', req.project.id, { versionId: version.id, format, sha256: hash })
    res.status(201).json({ message: `Файл ${format} добавлен к версии и ожидает модерации.`, file: rows[0] })
  } catch (error) {
    await fs.unlink(req.file.path).catch((cleanupError) => console.error(cleanupError))
    if (error.code === '23505') return res.status(409).json({ error: `Формат ${format} уже добавлен к этой версии.` })
    throw error
  }
})

app.put('/api/projects/:id/cover', authenticate, allow(...rolesWithProjectAccess), async (req, res, next) => {
  const { rows } = await pool.query('SELECT id, author_id FROM projects WHERE id = $1', [req.params.id])
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Модель не найдена.' })
  if (!['moderator', 'admin'].includes(req.user.role) && project.author_id !== req.user.id) {
    return res.status(403).json({ error: 'Можно изменить обложку только своей модели.' })
  }
  req.project = project
  next()
}, coverUpload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Выберите изображение обложки.' })
  const imageType = getImageType(await fs.readFile(req.file.path))
  const imageExtension = path.extname(req.file.originalname).toLowerCase()
  const expectedType = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[imageExtension]
  if (!imageType || imageType !== expectedType || imageType !== req.file.mimetype) {
    await fs.unlink(req.file.path)
    return res.status(400).json({ error: 'Содержимое файла не совпадает с форматом изображения.' })
  }
  const filename = `${randomUUID()}${imageExtension}`
  const coverPath = path.join(coverDir, filename)
  await fs.rename(req.file.path, coverPath)
  const coverUrl = `/api/covers/${filename}`
  try {
    await pool.query(
      `UPDATE projects SET cover_url = $1,
       status = CASE WHEN status = 'revisions' THEN 'revisions' ELSE 'pending' END
       WHERE id = $2`,
      [coverUrl, req.project.id],
    )
    await writeAudit(req.user.id, 'model_cover_uploaded', 'project', req.project.id)
  } catch (error) {
    await fs.unlink(coverPath).catch((cleanupError) => console.error(cleanupError))
    throw error
  }
  res.status(201).json({ coverUrl, message: 'Обложка загружена.' })
})

app.get('/api/covers/:filename', async (req, res) => {
  if (!/^[\da-f-]{36}\.(?:jpe?g|png|webp)$/i.test(req.params.filename)) return res.status(404).end()
  const coverPath = path.join(coverDir, req.params.filename)
  try {
    await fs.access(coverPath)
  } catch {
    return res.status(404).json({ error: 'Обложка не найдена.' })
  }
  res.sendFile(coverPath)
})

app.put('/api/projects/:id/preview', authenticate, allow(...rolesWithProjectAccess), async (req, res, next) => {
  const { rows } = await pool.query('SELECT id, author_id FROM projects WHERE id = $1', [req.params.id])
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Проект не найден.' })
  if (!['moderator', 'admin'].includes(req.user.role) && project.author_id !== req.user.id) {
    return res.status(403).json({ error: 'Можно загружать превью только своих проектов.' })
  }
  req.project = project
  next()
}, previewUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Выберите GLB-превью.' })
  const handle = await fs.open(req.file.path, 'r')
  const signature = Buffer.alloc(4)
  await handle.read(signature, 0, signature.length, 0)
  await handle.close()
  if (signature.toString('ascii') !== 'glTF') {
    await fs.unlink(req.file.path)
    return res.status(400).json({ error: 'Файл не является GLB-моделью.' })
  }
  const fileName = `${randomUUID()}.glb`
  const publicPath = path.join(previewDir, fileName)
  await fs.rename(req.file.path, publicPath)
  await pool.query(
    `UPDATE projects SET preview_model_path = $1,
     status = CASE WHEN status = 'revisions' THEN 'revisions' ELSE 'pending' END WHERE id = $2`,
    [fileName, req.project.id],
  )
  await writeAudit(req.user.id, 'model_preview_uploaded', 'project', req.project.id)
  res.status(201).json({ message: '3D-превью загружено и ожидает модерации.' })
})

app.get('/api/previews/:filename', async (req, res) => {
  if (!/^[\da-f-]{36}\.glb$/i.test(req.params.filename)) return res.status(404).end()
  const previewPath = path.join(previewDir, req.params.filename)
  try {
    await fs.access(previewPath)
  } catch {
    return res.status(404).json({ error: 'Превью не найдено.' })
  }
  res.type('model/gltf-binary').sendFile(previewPath)
})

app.post('/api/projects/:id/resubmit', authenticate, allow(...rolesWithProjectAccess), async (req, res) => {
  const { rows } = await pool.query('SELECT id, author_id, status, preview_model_path FROM projects WHERE id = $1', [req.params.id])
  const project = rows[0]
  if (!project) return res.status(404).json({ error: 'Проект не найден.' })
  if (project.author_id !== req.user.id && !['moderator', 'admin'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Можно повторно отправить только свой проект.' })
  }
  if (project.status !== 'revisions') return res.status(409).json({ error: 'Для проекта не запрошены исправления.' })
  const version = await latestModelVersion(project.id)
  if (!version || version.status !== 'pending' || !project.preview_model_path) {
    return res.status(409).json({ error: 'Загрузите исправленную версию файла и GLB-превью перед повторной отправкой.' })
  }
  await pool.query("UPDATE projects SET status = 'pending' WHERE id = $1", [project.id])
  await writeAudit(req.user.id, 'model_resubmitted', 'project', project.id, { versionId: version.id })
  res.json({ message: 'Исправленная версия отправлена на модерацию.' })
})

app.put('/api/admin/users/:id/role', authenticate, allow('admin'), async (req, res) => {
  const role = req.body?.role
  if (!['user', 'author', 'moderator', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Недопустимая роль.' })
  }
  const { rows } = await pool.query('UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role', [role, req.params.id])
  if (!rows[0]) return res.status(404).json({ error: 'Пользователь не найден.' })
  await writeAudit(req.user.id, 'user_role_changed', 'user', rows[0].id, { role })
  res.json({ user: rows[0] })
})

app.get('/api/pages/:slug', (_req, res) => {
  const pages = {
    about: { title: 'О каталоге', text: 'Маркетплейс VR Concept помогает находить, просматривать, лицензировать и получать 3D-модели. Каждая публикация проходит проверку, а для моделей с поддерживаемым GLB доступен интерактивный просмотр в браузере.' },
    privacy: { title: 'Персональные данные и cookies', text: 'При регистрации сохраняются имя, адрес электронной почты, хеш пароля и сведения о согласии с условиями. Для защиты входа используется сессионная cookie HttpOnly и SameSite=Strict, сроком до 7 дней; в production также устанавливается Secure. Cookie не доступна JavaScript. Аналитические и рекламные cookies не используются. Данные аккаунта нужны для входа, работы библиотеки, загрузок и обращений в службу поддержки.' },
    offer: { title: 'Условия использования сервиса', text: 'Каталог предоставляет поиск, просмотр и получение 3D-моделей. Условия использования каждой модели указаны в её карточке; перед получением модели ознакомьтесь с лицензией и требованиями к указанию автора. Покупки платных моделей сейчас демонстрационные: доступ к файлу открывается без списания денег. Для работы с аккаунтом и библиотекой требуется регистрация.' },
    moderation: { title: 'Правила модерации контента', text: 'К публикации допускаются материалы, размещение и лицензирование которых разрешено правообладателем. Автор подтверждает права, указывает происхождение сторонних компонентов и атрибуцию, когда этого требует лицензия. Модерация может запросить исправления, скрыть или отклонить материал. Порядок жалоб и сроков рассмотрения должны быть закреплены в утверждённых правилах.' },
    terms: { title: 'Правила публикации', text: 'Публикуйте только материалы, на которые у вас есть законные права. Для каждой модели подтвердите происхождение файлов, укажите лицензию, формат, технические сведения и состав поставки. Новые модели и версии проходят модерацию.' },
  }
  const page = pages[_req.params.slug]
  if (!page) return res.status(404).json({ error: 'Страница не найдена.' })
  res.json(page)
})

const clientBuild = path.resolve(here, '..', '..', 'frontend', 'dist')
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientBuild))
  app.get('/{*path}', async (_req, res, next) => {
    try {
      await fs.access(path.join(clientBuild, 'index.html'))
      res.sendFile(path.join(clientBuild, 'index.html'))
    } catch (error) {
      next(error)
    }
  })
}

app.use((error, req, res, _next) => {
  if (error.status === 400 && error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный JSON в запросе.' })
  }
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    let message = 'Файл модели должен быть не больше 2 ГБ.'
    if (error.field === 'image') message = 'Картинка должна быть не больше 10 МБ.'
    else if (req.path.endsWith('/preview')) message = 'GLB-превью должно быть не больше 100 МБ.'
    return res.status(413).json({ error: message })
  }
  if (error.message?.startsWith('Допустимы архивы') ||
      error.message?.startsWith('Формат файла или MIME-тип') ||
      error.message?.startsWith('Для 3D-превью') ||
      error.message?.startsWith('Обложка должна быть')) {
    return res.status(400).json({ error: error.message })
  }
  console.error(error)
  res.status(500).json({ error: 'Внутренняя ошибка сервера.' })
})

await fs.mkdir(uploadDir, { recursive: true })
await fs.mkdir(previewDir, { recursive: true })
await fs.mkdir(coverDir, { recursive: true })
await initializeDatabase()
app.listen(port, () => console.log(`VR Concept catalog API listening on http://localhost:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await pool.end()
    process.exit(0)
  })
}
