#!/bin/sh
set -eu

node --input-type=module <<'EOF'
import pg from 'pg'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const attempts = 30

for (let attempt = 1; attempt <= attempts; attempt += 1) {
  try {
    await pool.query('SELECT 1')
    await pool.end()
    process.exit(0)
  } catch (error) {
    if (attempt === attempts) {
      console.error(error.message)
      process.exit(1)
    }
    console.log(`Waiting for PostgreSQL (${attempt}/${attempts})...`)
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}
EOF

exec node backend/src/index.js
