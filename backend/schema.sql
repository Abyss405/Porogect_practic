CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user'
    CHECK (role IN ('user', 'author', 'moderator', 'admin')),
  bio TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  description TEXT NOT NULL,
  industry TEXT NOT NULL,
  project_type TEXT NOT NULL,
  platform TEXT NOT NULL,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  cover_url TEXT NOT NULL,
  gallery TEXT[] NOT NULL DEFAULT '{}',
  video_url TEXT,
  requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  license TEXT NOT NULL DEFAULT 'Лицензия автора',
  tags TEXT[] NOT NULL DEFAULT '{}',
  model_format TEXT NOT NULL DEFAULT '',
  vertex_count BIGINT CHECK (vertex_count IS NULL OR vertex_count >= 0),
  polygon_count BIGINT CHECK (polygon_count IS NULL OR polygon_count >= 0),
  texture_count INTEGER CHECK (texture_count IS NULL OR texture_count >= 0),
  has_pbr BOOLEAN NOT NULL DEFAULT FALSE,
  has_uv BOOLEAN NOT NULL DEFAULT FALSE,
  has_animation BOOLEAN NOT NULL DEFAULT FALSE,
  has_rig BOOLEAN NOT NULL DEFAULT FALSE,
  is_vr_optimized BOOLEAN NOT NULL DEFAULT FALSE,
  compatibility JSONB NOT NULL DEFAULT '{}'::jsonb,
  contents TEXT[] NOT NULL DEFAULT '{}',
  attribution TEXT NOT NULL DEFAULT '',
  ai_disclosure TEXT NOT NULL DEFAULT '',
  rights_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  preview_model_path TEXT,
  demo_url TEXT NOT NULL DEFAULT '',
  age_rating TEXT NOT NULL DEFAULT '0+' CHECK (age_rating IN ('0+', '6+', '12+', '16+', '18+')),
  allow_donation BOOLEAN NOT NULL DEFAULT FALSE,
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'revisions', 'published', 'hidden', 'archived')),
  downloads_count INTEGER NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('paid', 'refunded')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  provider TEXT NOT NULL DEFAULT 'demo',
  request_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, project_id)
);

CREATE TABLE IF NOT EXISTS downloads (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, project_id)
);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS model_format TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS vertex_count BIGINT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS polygon_count BIGINT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS texture_count INTEGER;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS has_pbr BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS has_uv BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS has_animation BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS has_rig BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_vr_optimized BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS compatibility JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS contents TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS attribution TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS ai_disclosure TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS rights_confirmed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects DROP COLUMN IF EXISTS allow_donation;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS preview_model_path TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS demo_url TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS age_rating TEXT NOT NULL DEFAULT '0+';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS allow_donation BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_age_rating_check;
ALTER TABLE projects ADD CONSTRAINT projects_age_rating_check
  CHECK (age_rating IN ('0+', '6+', '12+', '16+', '18+'));
ALTER TABLE projects DROP COLUMN IF EXISTS download_path;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_status_check;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'projects_status_mvp_check' AND conrelid = 'projects'::regclass
  ) THEN
    ALTER TABLE projects ADD CONSTRAINT projects_status_mvp_check
      CHECK (status IN ('draft', 'pending', 'revisions', 'published', 'hidden', 'archived'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS author_applications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  portfolio_url TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'more_info')),
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewer_comment TEXT NOT NULL DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS author_applications_one_pending_idx
  ON author_applications (user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS model_versions (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  file_path TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size >= 0),
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, version_number)
);

CREATE TABLE IF NOT EXISTS model_version_files (
  id SERIAL PRIMARY KEY,
  model_version_id INTEGER NOT NULL REFERENCES model_versions(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('GLB', 'GLTF', 'FBX', 'OBJ', 'BLEND', 'STL', 'USD', 'USDZ', 'ZIP', '7Z', 'RAR', 'M3D', 'A3D', 'STEP', 'IGES')),
  file_path TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size >= 0),
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (model_version_id, format)
);
ALTER TABLE model_version_files DROP CONSTRAINT IF EXISTS model_version_files_format_check;
ALTER TABLE model_version_files ADD CONSTRAINT model_version_files_format_check
  CHECK (format IN ('GLB', 'GLTF', 'FBX', 'OBJ', 'BLEND', 'STL', 'USD', 'USDZ', 'ZIP', '7Z', 'RAR', 'M3D', 'A3D', 'STEP', 'IGES'));

INSERT INTO model_version_files (model_version_id, format, file_path, original_name, file_size, sha256, status, created_at)
SELECT mv.id,
  CASE
    WHEN upper(regexp_replace(mv.original_name, '^.*[.]', '')) IN ('GLB', 'GLTF', 'FBX', 'OBJ', 'BLEND', 'STL', 'USD', 'USDZ', 'ZIP', '7Z', 'RAR', 'M3D', 'A3D', 'STEP', 'IGES')
      THEN upper(regexp_replace(mv.original_name, '^.*[.]', ''))
    ELSE upper(p.model_format)
  END,
  mv.file_path, mv.original_name, mv.file_size, mv.sha256,
  CASE mv.status
    WHEN 'approved' THEN 'approved'
    WHEN 'rejected' THEN 'rejected'
    WHEN 'superseded' THEN 'superseded'
    ELSE 'pending'
  END,
  mv.created_at
FROM model_versions mv
JOIN projects p ON p.id = mv.project_id
ON CONFLICT (model_version_id, format) DO NOTHING;

CREATE INDEX IF NOT EXISTS model_version_files_version_idx
  ON model_version_files (model_version_id, status, format);

CREATE TABLE IF NOT EXISTS license_templates (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  attribution_required BOOLEAN NOT NULL DEFAULT FALSE,
  commercial_use BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS license_versions (
  id SERIAL PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES license_templates(id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL,
  body TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (template_id, version_number)
);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS license_template_id INTEGER
  REFERENCES license_templates(id) ON DELETE RESTRICT;

ALTER TABLE purchases ADD COLUMN IF NOT EXISTS license_version_id INTEGER
  REFERENCES license_versions(id) ON DELETE RESTRICT;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS model_version_id INTEGER
  REFERENCES model_versions(id) ON DELETE RESTRICT;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS order_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS request_id UUID;
ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_user_id_project_id_key;
DROP INDEX IF EXISTS purchases_user_project_version_idx;
CREATE INDEX IF NOT EXISTS purchases_user_project_version_idx
  ON purchases (user_id, project_id, model_version_id) WHERE model_version_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS purchases_request_id_idx ON purchases (request_id) WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS license_acceptances (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  model_version_id INTEGER REFERENCES model_versions(id) ON DELETE RESTRICT,
  license_version_id INTEGER NOT NULL REFERENCES license_versions(id) ON DELETE RESTRICT,
  license_sha256 TEXT NOT NULL,
  acceptance_source TEXT NOT NULL CHECK (acceptance_source IN ('free_download', 'demo_purchase')),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE license_acceptances DROP CONSTRAINT IF EXISTS license_acceptances_acceptance_source_check;
UPDATE license_acceptances SET acceptance_source = 'demo_purchase' WHERE acceptance_source = 'test_card_purchase';
ALTER TABLE license_acceptances ADD CONSTRAINT license_acceptances_acceptance_source_check
  CHECK (acceptance_source IN ('free_download', 'demo_purchase'));
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS license_acceptance_id INTEGER
  REFERENCES license_acceptances(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS entitlements (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  model_version_id INTEGER REFERENCES model_versions(id) ON DELETE RESTRICT,
  license_acceptance_id INTEGER NOT NULL REFERENCES license_acceptances(id) ON DELETE RESTRICT,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, project_id, model_version_id)
);

CREATE TABLE IF NOT EXISTS moderation_reviews (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  model_version_id INTEGER REFERENCES model_versions(id) ON DELETE SET NULL,
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decision TEXT NOT NULL CHECK (decision IN ('published', 'revisions', 'archived', 'hidden')),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TABLE IF EXISTS test_payment_cards;

CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'reviewing', 'resolved', 'rejected')),
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS projects_search_v2_idx
  ON projects USING GIN (to_tsvector('russian', title || ' ' || summary || ' ' || description || ' ' || author_name));
CREATE INDEX IF NOT EXISTS projects_tags_idx ON projects USING GIN (tags);
CREATE INDEX IF NOT EXISTS projects_catalog_idx ON projects (status, created_at DESC);
CREATE INDEX IF NOT EXISTS downloads_project_idx ON downloads (project_id);
CREATE INDEX IF NOT EXISTS model_versions_project_idx ON model_versions (project_id, version_number DESC);
CREATE INDEX IF NOT EXISTS entitlements_user_idx ON entitlements (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS entitlements_legacy_unique_idx
  ON entitlements (user_id, project_id) WHERE model_version_id IS NULL;
