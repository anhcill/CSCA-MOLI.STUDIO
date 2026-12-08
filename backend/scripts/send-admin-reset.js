/**
 * Script: Gửi email reset password cho admin
 * Chạy: node scripts/send-admin-reset.js
 *
 * Yêu cầu biến môi trường ( Railway variables hoặc local .env ):
 *   DATABASE_URL / DATABASE_PUBLIC_URL
 *   BREVO_API_KEY
 *   FRONTEND_URL
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const crypto = require('crypto');
const axios = require('axios');
const { getPrimaryFrontendUrl } = require('../src/utils/frontendUrl');

const pool = new (require('pg').Pool)({
  connectionString: process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL,
  ssl: { rejectUnauthorized: false },
});

const BREVO_API_KEY = process.env.BREVO_API_KEY;
const SENDER_EMAIL = process.env.EMAIL_SENDER || 'cloudlystudio05@gmail.com';
const SENDER_NAME  = process.env.EMAIL_SENDER_NAME || 'Moly CSCA';
const FRONTEND_URL = getPrimaryFrontendUrl();

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function findAdmin(email) {
  const result = await pool.query(
    `SELECT id, email, full_name, is_active
     FROM users
     WHERE email = $1 AND role = 'admin' AND is_active = true`,
    [email.toLowerCase()]
  );
  return result.rows[0] || null;
}

async function findAdminByUsername(username) {
  const result = await pool.query(
    `SELECT id, email, full_name, is_active
     FROM users
     WHERE username = $1 AND role = 'admin' AND is_active = true`,
    [username.toLowerCase()]
  );
  return result.rows[0] || null;
}

async function upsertResetToken(userId) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 phút

  await pool.query(
    `UPDATE users
     SET password_reset_token = $1, password_reset_expires = $2
     WHERE id = $3`,
    [tokenHash, expiresAt, userId]
  );

  return rawToken;
}

function buildEmailHtml({ name, resetUrl }) {
  const safeName = String(name || 'ban')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const safeResetUrl = String(resetUrl || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Dat lai mat khau</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#111827">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:#f4f4f5;padding:32px 16px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:580px;background:#ffffff;border:1px solid #e4e4e7;border-radius:10px;overflow:hidden">
          <tr>
            <td style="padding:20px 32px;border-bottom:1px solid #f4f4f5">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-size:14px;font-weight:700;letter-spacing:0.04em;color:#111827">Moly CSCA</td>
                  <td align="right" style="font-size:12px;font-weight:500;color:#71717a">Bao mat</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 28px;font-size:15px;line-height:1.65;color:#3f3f46">
              <h1 style="margin:0 0 6px;color:#111827;font-size:21px;line-height:1.35;font-weight:700;letter-spacing:-0.015em">Dat lai mat khau admin</h1>
              <p style="margin:0 0 20px;color:#71717a;font-size:14px">Xin chao ${safeName}, yeu cau dat lai mat khau da duoc ghi nhan.</p>
              <p style="margin:0 0 20px">Nhan vao nut ben duoi de tao mat khau moi cho tai khoan admin. Lien ket co hieu luc trong <strong>15 phut</strong>.</p>
              <div style="margin:24px 0">
                <a href="${safeResetUrl}" style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;font-weight:600;border-radius:7px;text-decoration:none;font-size:14px;line-height:1.2">Dat lai mat khau</a>
              </div>
              <p style="margin:20px 0 8px;color:#71717a;font-size:13px">Neu nut khong hoat dong, sao chep duong dan sau vao trinh duyet:</p>
              <div style="word-break:break-all;background:#fafafa;border:1px solid #e4e4e7;border-radius:6px;padding:10px 12px;color:#52525b;font-size:12px;line-height:1.5">${safeResetUrl}</div>
              <div style="margin:20px 0 0;background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:14px 16px;color:#52525b;font-size:13px;line-height:1.6">
                Lien ket dat lai se het han sau 15 phut. Neu ban khong yeu cau thao tac nay, hay bo qua email.
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#fafafa;border-top:1px solid #f4f4f5">
              <p style="margin:0 0 4px;color:#71717a;font-size:12px">Email tu dong tu Moly CSCA.</p>
              <p style="margin:0;color:#a1a1aa;font-size:12px">&#169; 2026 Moly CSCA</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendEmailViaBrevo({ to, subject, html }) {
  if (!BREVO_API_KEY) {
    console.warn('  [WARN] BREVO_API_KEY not set — email will be skipped');
    return;
  }
  await axios.post(
    'https://api.brevo.com/v3/smtp/email',
    {
      sender: { email: SENDER_EMAIL, name: SENDER_NAME },
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: subject,
    },
    {
      headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json' },
      timeout: 15000,
    }
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(`
  Usage:
    node scripts/send-admin-reset.js <email>
    node scripts/send-admin-reset.js --username <username>
    node scripts/send-admin-reset.js --list           # list all admins
    node scripts/send-admin-reset.js --help

  Examples:
    node scripts/send-admin-reset.js admin@example.com
    node scripts/send-admin-reset.js --username ducan
`);
    process.exit(0);
  }

  // ── List all admins ──────────────────────────────────────────────────────────
  if (args[0] === '--list') {
    const result = await pool.query(
      `SELECT id, username, email, full_name, is_active, created_at
       FROM users
       WHERE role = 'admin'
       ORDER BY created_at DESC`
    );
    if (result.rows.length === 0) {
      console.log('  Khong co tai khoan admin nao.');
    } else {
      console.log(`\n  Danh sach admin (${result.rows.length}):\n`);
      for (const u of result.rows) {
        console.log(`  ID: ${u.id}  |  ${u.username}  |  ${u.email}  |  ${u.full_name}  |  active: ${u.is_active}`);
      }
      console.log();
    }
    await pool.end();
    return;
  }

  // ── Find user ───────────────────────────────────────────────────────────────
  let user;

  if (args[0] === '--username' && args[1]) {
    user = await findAdminByUsername(args[1]);
  } else {
    user = await findAdmin(args[0]);
  }

  if (!user) {
    console.error('  [ERROR] Khong tim thay tai khoan admin voi thong tin nay.');
    await pool.end();
    process.exit(1);
  }

  console.log(`  Tim thay admin: ${user.full_name} <${user.email}> (ID: ${user.id})`);

  // ── Generate reset token ───────────────────────────────────────────────────
  const rawToken = await upsertResetToken(user.id);
  const resetUrl = `${FRONTEND_URL}/reset-password?token=${rawToken}&id=${user.id}`;

  console.log(`  Token da duoc luu vao DB (hieu luc 15 phut).`);
  console.log(`  Reset URL: ${resetUrl}\n`);

  // ── Send email ──────────────────────────────────────────────────────────────
  console.log('  Dang gui email...');
  try {
    await sendEmailViaBrevo({
      to: user.email,
      subject: 'Dat lai mat khau Moly CSCA',
      html: buildEmailHtml({ name: user.full_name, resetUrl }),
    });
    console.log('  [OK] Email da gui thanh cong!');
  } catch (err) {
    const msg = err?.response?.data?.message || err.message;
    console.error(`  [ERROR] Gui email that bai: ${msg}`);
    console.error('  [INFO] Ban van co the copy reset URL o tren de gui thu cong.');
  }

  await pool.end();
}

main().catch(async (err) => {
  console.error('  [ERROR]', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
