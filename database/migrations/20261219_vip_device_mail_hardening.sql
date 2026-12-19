-- ============================================================
-- Hardening migration: Email uniqueness, VIP external_ref idempotency,
-- partial pending_vip_grants external_ref index, and one-time
-- device_login_requests claim tracking.
-- Safe to run repeatedly on startup (fully idempotent).
-- ============================================================

-- 1. Case-insensitive unique email index on users (guarded if duplicates exist)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM (
      SELECT LOWER(email)
      FROM users
      WHERE email IS NOT NULL
      GROUP BY LOWER(email)
      HAVING COUNT(*) > 1
    ) dups
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
      ON users (LOWER(email))
      WHERE email IS NOT NULL;
  ELSE
    RAISE NOTICE 'Skipped uq_users_email_lower because duplicate case-insensitive emails exist';
  END IF;
END $$;

-- 2. Add external_ref idempotency key to user_vip_entitlements
ALTER TABLE user_vip_entitlements
  ADD COLUMN IF NOT EXISTS external_ref VARCHAR(160);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_vip_entitlements_external_ref
  ON user_vip_entitlements (external_ref)
  WHERE external_ref IS NOT NULL;

-- 3. Make pending_vip_grants external_ref unique index partial (status = 'pending')
-- so cancelled or already-claimed pending grants do not block re-granting.
DO $$
DECLARE
  idx_def TEXT;
BEGIN
  SELECT indexdef INTO idx_def
  FROM pg_indexes
  WHERE schemaname = current_schema()
    AND tablename = 'pending_vip_grants'
    AND indexname = 'idx_pending_vip_grants_external_ref';

  IF idx_def IS NOT NULL AND idx_def NOT ILIKE '%pending%' THEN
    DROP INDEX IF EXISTS idx_pending_vip_grants_external_ref;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_vip_grants_external_ref
  ON pending_vip_grants (external_ref)
  WHERE external_ref IS NOT NULL AND status = 'pending';

-- 4. One-time consumption + device_key tracking on device_login_requests
ALTER TABLE device_login_requests
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS new_device_key VARCHAR(128);
