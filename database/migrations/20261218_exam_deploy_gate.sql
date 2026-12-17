CREATE TABLE IF NOT EXISTS exam_deploy_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  hold_until timestamptz NOT NULL DEFAULT '-infinity'
);
INSERT INTO exam_deploy_gate (singleton) VALUES (true) ON CONFLICT DO NOTHING;
