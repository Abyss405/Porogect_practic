import './env.js'
import pg from 'pg'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const { Pool } = pg
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const here = path.dirname(fileURLToPath(import.meta.url))

export async function initializeDatabase() {
  const schema = await fs.readFile(path.join(here, '..', 'schema.sql'), 'utf8')
  await pool.query(schema)
  const licenseTemplates = [
    ['free-attribution', 'Бесплатная с атрибуцией', 'Бесплатная выдача с указанием автора.', true, false],
    ['free-restricted', 'Бесплатная с ограничениями', 'Бесплатная выдача с ограничениями по использованию.', false, false],
    ['standard-paid', 'Стандартная платная', 'Тестовая лицензия для конечных проектов.', false, true],
    ['editorial', 'Редакционная / некоммерческая', 'Только редакционное и некоммерческое использование.', true, false],
    ['cc0-1.0', 'CC0 1.0 (Общественное достояние)', 'Материал предоставляется без ограничений в объёме, предусмотренном CC0 1.0.', false, true],
    ['cc-by-4.0', 'CC-BY 4.0 (С указанием авторства)', 'Разрешено использование с указанием автора, ссылкой на лицензию и обозначением изменений.', true, true],
  ]
  for (const [slug, name, summary, attributionRequired, commercialUse] of licenseTemplates) {
    const officialText = slug === 'cc0-1.0'
      ? 'https://creativecommons.org/publicdomain/zero/1.0/'
      : slug === 'cc-by-4.0'
        ? 'https://creativecommons.org/licenses/by/4.0/'
        : ''
    const body = officialText
      ? `${name}. ${summary} Официальный текст: ${officialText} Перед использованием проверьте применимость лицензии к конкретному материалу и юрисдикции.`
      : `Демонстрационная редакция лицензии «${name}». ${summary} Не является юридически утверждённым договором; условия требуют проверки юристом VR Concept до реальных продаж.`
    const sha256 = createHash('sha256').update(body).digest('hex')
    const { rows } = await pool.query(
      `INSERT INTO license_templates (slug, name, summary, attribution_required, commercial_use)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, summary = EXCLUDED.summary,
         attribution_required = EXCLUDED.attribution_required, commercial_use = EXCLUDED.commercial_use
       RETURNING id`,
      [slug, name, summary, attributionRequired, commercialUse],
    )
    await pool.query(
      `INSERT INTO license_versions (template_id, version_number, body, sha256)
       VALUES ($1,1,$2,$3) ON CONFLICT (template_id, version_number) DO NOTHING`,
      [rows[0].id, body, sha256],
    )
  }
  const localSeedCovers = [
    ['virtual-lab', '/images/cover-education.svg'],
    ['industrial-safety', '/images/cover-industry.svg'],
    ['architecture-tour', '/images/cover-architecture.svg'],
    ['anatomy-xr', '/images/cover-education.svg'],
    ['space-mission', '/images/cover-default.svg'],
    ['machine-simulator', '/images/cover-industry.svg'],
  ]
  for (const [slug, coverUrl] of localSeedCovers) {
    await pool.query(
      `UPDATE projects SET cover_url = $1 WHERE slug = $2
       AND cover_url NOT LIKE '/images/%' AND cover_url NOT LIKE '/api/covers/%'`,
      [coverUrl, slug],
    )
  }
  await pool.query(
    `UPDATE projects SET cover_url = '/images/cover-default.svg'
     WHERE cover_url NOT LIKE '/images/%' AND cover_url NOT LIKE '/api/covers/%'`,
  )
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM projects')
  if (rows[0].count > 0) return

  const projects = [
    ['virtual-lab', 'Виртуальная лаборатория', 'Исследуйте сложные процессы в безопасной цифровой среде.', 'Интерактивная лаборатория помогает изучать устройство оборудования и экспериментировать без риска для реальных объектов. Проект подходит для занятий в классе и самостоятельной работы.', 'Образование', 'Обучение / тренажёр', 'PC VR', 'Академия VR Concept', '/images/cover-education.svg', 0, 'Открытая лицензия для учебного использования'],
    ['industrial-safety', 'Промышленная безопасность', 'Практика действий в нештатных ситуациях без риска.', 'VR-тренажёр знакомит с правилами безопасной работы на производстве. Сценарии помогают отработать последовательность действий и оценить результаты обучения.', 'Промышленность', 'Обучение / тренажёр', 'Meta Quest', 'VR Concept × Партнёры', '/images/cover-industry.svg', 4900, 'Коммерческая лицензия'],
    ['architecture-tour', 'Архитектурная экскурсия', 'Пройдите по будущему зданию до начала строительства.', 'Виртуальная прогулка по архитектурному проекту позволяет оценить пространство, материалы и планировочные решения в масштабе 1:1.', 'Строительство / архитектура', 'Демонстрация / презентация', 'PC VR', 'Дизайн-лаборатория', '/images/cover-architecture.svg', 0, 'Лицензия Creative Commons'],
    ['anatomy-xr', 'Анатомия в VR', 'Объёмная модель человеческого тела для обучения.', 'Рассматривайте анатомические структуры в интерактивном пространстве, переключайте слои и изучайте взаимное расположение органов.', 'Медицина', 'Обучение / тренажёр', 'WebXR', 'Медицинский XR-центр', '/images/cover-education.svg', 2900, 'Коммерческая лицензия'],
    ['space-mission', 'Миссия: космос', 'Познакомьтесь с устройством космической станции.', 'Образовательная игра с заданиями и интерактивными объектами. Подходит для знакомства с инженерией и основами космонавтики.', 'Образование', 'Игра / развлечение', 'Meta Quest', 'Космос детям', '/images/cover-default.svg', 0, 'Открытая лицензия для учебного использования'],
    ['machine-simulator', 'Основы машиностроения', 'Интерактивная демонстрация устройства механизмов.', 'Разберите виртуальный механизм на компоненты, изучите кинематику узлов и пройдите короткие практические задания.', 'Промышленность', 'Виртуальный прототип', 'PC VR', 'Инженерный практикум', '/images/cover-industry.svg', 6500, 'Коммерческая лицензия'],
  ]
  for (const [slug, title, summary, description, industry, type, platform, author, cover, price, license] of projects) {
    await pool.query(
      `INSERT INTO projects
        (slug, title, summary, description, industry, project_type, platform, author_name,
         cover_url, price, license, status, requirements)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'published',
         '{"Операционная система":"Windows 10/11","Память":"8 ГБ ОЗУ","ПО":"VR Concept Player"}'::jsonb)`,
      [slug, title, summary, description, industry, type, platform, author, cover, price, license],
    )
  }
}

export default pool
