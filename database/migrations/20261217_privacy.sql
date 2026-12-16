ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_public boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS under16 boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS privacy_cookie_events (
  id bigserial PRIMARY KEY,
  browser_id uuid NOT NULL,
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  analytics boolean NOT NULL,
  notice_version varchar(30) NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS privacy_cookie_user_idx ON privacy_cookie_events(user_id, recorded_at DESC);
CREATE TABLE IF NOT EXISTS privacy_deletion_requests (
  id bigserial PRIMARY KEY,
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewing','cancelled','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewer_id bigint REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS privacy_single_open_request ON privacy_deletion_requests(user_id)
  WHERE status IN ('pending','reviewing');
