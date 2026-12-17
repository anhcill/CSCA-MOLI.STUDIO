CREATE TABLE IF NOT EXISTS report_mail_events (
  audit_id integer PRIMARY KEY REFERENCES admin_audit_logs(id) ON DELETE CASCADE,
  message_id text NOT NULL,
  delivered_at timestamptz,
  opened_at timestamptz,
  failed_at timestamptz,
  checked_at timestamptz NOT NULL DEFAULT now()
);
