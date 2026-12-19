-- Pending VIP grants for users who have not registered on Moly CSCA yet.
-- Automatically claimed on signup or first login (email/password, Google, Facebook).

CREATE TABLE IF NOT EXISTS pending_vip_grants (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  email_normalized VARCHAR(255) NOT NULL,
  full_name VARCHAR(255),
  package_id INTEGER REFERENCES vip_packages(id) ON DELETE SET NULL,
  package_name VARCHAR(255) NOT NULL,
  tier VARCHAR(20) NOT NULL DEFAULT 'vip',
  duration_days INTEGER NOT NULL,
  fixed_expires_at TIMESTAMPTZ,
  allowed_subjects TEXT[] NOT NULL DEFAULT ARRAY['*']::text[],
  reason TEXT,
  source VARCHAR(40) NOT NULL DEFAULT 'admin_manual',
  external_ref VARCHAR(120),
  granted_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  granted_by_label VARCHAR(255),
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  claimed_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  claimed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_by_label VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pending_vip_grants_email_pending
  ON pending_vip_grants(email_normalized)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_pending_vip_grants_status_created
  ON pending_vip_grants(status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_vip_grants_external_ref
  ON pending_vip_grants(external_ref)
  WHERE external_ref IS NOT NULL AND status = 'pending';
