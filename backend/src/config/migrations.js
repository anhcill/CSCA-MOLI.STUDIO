const fs = require("fs");
const path = require("path");
const pool = require("../config/database");
const Ticket = require("../models/Ticket");
const { seedLaunchTheoryMaterials } = require("../services/materialSeedService");
const { seedLaunchVocabulary } = require("../services/vocabularySeedService");

/**
 * Run database optimizations - Add indexes for better performance
 * This will run automatically when the server starts
 */
async function runOptimizations() {
  const start = Date.now();
  try {
    await pool.query(fs.readFileSync(path.resolve(__dirname, "../../../database/migrations/20261218_exam_deploy_gate.sql"), "utf8"));
    await pool.query(fs.readFileSync(path.resolve(__dirname, "../../../database/migrations/20261217_privacy.sql"), "utf8"));
    // Ticket tables
    await Ticket.initTables();

    // ── Coupon tables ──────────────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS coupons (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        description TEXT,
        discount_type VARCHAR(20) NOT NULL, -- 'percentage' | 'fixed'
        discount_value INTEGER NOT NULL,
        min_order_amount INTEGER DEFAULT 0,
        max_uses INTEGER,
        user_limit INTEGER DEFAULT 1,
        valid_from TIMESTAMP,
        valid_until TIMESTAMP,
        is_active BOOLEAN DEFAULT TRUE,
        applicable_packages INTEGER[],
        applicable_tiers TEXT[] DEFAULT ARRAY['all'],
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        used_count INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS coupon_usages (
        id SERIAL PRIMARY KEY,
        coupon_id INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
        discount_amount INTEGER NOT NULL DEFAULT 0,
        final_amount INTEGER NOT NULL DEFAULT 0,
        original_amount INTEGER NOT NULL DEFAULT 0,
        used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_coupon_usages_coupon ON coupon_usages(coupon_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_coupon_usages_user ON coupon_usages(user_id)`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS promotion_banners (
        id SERIAL PRIMARY KEY,
        title VARCHAR(160) NOT NULL,
        content TEXT NOT NULL,
        coupon_code VARCHAR(50),
        cta_text VARCHAR(80) DEFAULT 'Dùng mã ngay',
        badge_text VARCHAR(80),
        theme VARCHAR(30) DEFAULT 'gold',
        placement VARCHAR(50) DEFAULT 'checkout',
        priority INTEGER DEFAULT 0,
        starts_at TIMESTAMP,
        ends_at TIMESTAMP,
        is_active BOOLEAN DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_promotion_banners_active ON promotion_banners(placement, is_active, priority DESC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_promotion_banners_coupon ON promotion_banners(UPPER(coupon_code))`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS admin_import_review_ledgers (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ledger_key TEXT NOT NULL,
        source JSONB DEFAULT '{}'::jsonb,
        question_count INTEGER DEFAULT 0,
        ledger JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, ledger_key)
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_import_review_ledgers_user_updated
      ON admin_import_review_ledgers(user_id, updated_at DESC)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS admin_exam_ai_runs (
        id SERIAL PRIMARY KEY,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        action VARCHAR(60) NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'completed',
        summary JSONB NOT NULL DEFAULT '{}'::jsonb,
        run_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(exam_id, action)
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_exam_ai_runs_exam_created
      ON admin_exam_ai_runs(exam_id, created_at DESC)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS admin_exam_source_files (
        id SERIAL PRIMARY KEY,
        exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        file_type VARCHAR(20) NOT NULL,
        file_size INTEGER NOT NULL DEFAULT 0,
        text_content TEXT NOT NULL DEFAULT '',
        pages INTEGER,
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_exam_source_files_exam_created
      ON admin_exam_source_files(exam_id, created_at DESC)
    `);
    await pool.query(`
      ALTER TABLE admin_exam_source_files
      ADD COLUMN IF NOT EXISTS file_data BYTEA,
      ADD COLUMN IF NOT EXISTS is_exam_paper BOOLEAN NOT NULL DEFAULT FALSE
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_exam_source_files_exam_paper
      ON admin_exam_source_files(exam_id, is_exam_paper, created_at DESC)
      WHERE is_exam_paper = TRUE
    `);

    // Forum tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS posts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        image_url VARCHAR(500),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      ALTER TABLE posts
      ADD COLUMN IF NOT EXISTS post_type VARCHAR(30) DEFAULT 'community',
      ADD COLUMN IF NOT EXISTS is_official BOOLEAN DEFAULT FALSE
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS post_likes (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(post_id, user_id)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS post_comments (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Indexes
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_user ON exam_attempts(exam_id, user_id, status)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exam_attempts_user_completed_submit ON exam_attempts(user_id, submit_time DESC) WHERE status = 'completed'`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_status ON exam_attempts(exam_id, status)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exam_attempts_score ON exam_attempts(exam_id, user_id, total_score) WHERE status = 'completed'`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_ai_insights_user_type_attempt ON ai_insights(user_id, insight_type, attempt_id, created_at DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_answers_attempt_correct ON user_answers(attempt_id, is_correct)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_questions_exam_id ON questions(exam_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_subjects_code ON subjects(code)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exams_subject_status ON exams(subject_id, status, publish_date DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_answers_question_id ON answers(question_id, answer_key)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_posts_type ON posts(post_type, created_at DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_post_likes_post_id ON post_likes(post_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_post_comments_post_id ON post_comments(post_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_answers_attempt_id ON user_answers(attempt_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_answers_question_id ON user_answers(question_id)`,
    );
    await pool.query(`
      ALTER TABLE user_answers
      ALTER COLUMN selected_answer_key TYPE VARCHAR(30)
      USING selected_answer_key::VARCHAR(30),
      ADD COLUMN IF NOT EXISTS score_awarded NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS max_score NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS grading_status VARCHAR(20),
      ADD COLUMN IF NOT EXISTS grading_feedback TEXT,
      ADD COLUMN IF NOT EXISTS grading_result JSONB,
      ADD COLUMN IF NOT EXISTS graded_at TIMESTAMP
    `);
    await pool.query(`
      ALTER TABLE exam_attempts
      ADD COLUMN IF NOT EXISTS total_possible_score NUMERIC(8,2),
      ADD COLUMN IF NOT EXISTS score_percentage NUMERIC(7,3),
      ADD COLUMN IF NOT EXISTS total_pending_grading INTEGER NOT NULL DEFAULT 0
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_vocab_subject_topic ON vocabulary_items(subject, topic) WHERE is_active = TRUE`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_vocab_search ON vocabulary_items(word_cn, pinyin, word_vn) WHERE is_active = TRUE`,
    );
    const vocabSeed = await seedLaunchVocabulary(pool);
    if (!vocabSeed.skipped && vocabSeed.inserted > 0) {
      console.log(`✅ Seeded ${vocabSeed.inserted} launch vocabulary items`);
    }

    // Allow decimal scoring for exam setup and per-question points.
    await pool.query(`
      ALTER TABLE exams
      ALTER COLUMN total_points TYPE NUMERIC(6,2)
      USING total_points::NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS start_time TIMESTAMP,
      ADD COLUMN IF NOT EXISTS end_time TIMESTAMP
    `);
    await pool.query(`
      ALTER TABLE questions
      ALTER COLUMN points TYPE NUMERIC(6,2)
      USING points::NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS delete_reason TEXT,
      ADD COLUMN IF NOT EXISTS deleted_question_number INTEGER,
      ADD COLUMN IF NOT EXISTS explanation_image_url TEXT
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_questions_deleted_at ON questions(deleted_at)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_questions_exam_active ON questions(exam_id, question_number) WHERE deleted_at IS NULL`,
    );

    // Analyze tables
    const tables = [
      "exams",
      "exam_attempts",
      "questions",
      "answers",
      "subjects",
      "posts",
      "post_likes",
      "post_comments",
      "user_answers",
    ];
    await Promise.all(tables.map((t) => pool.query(`ANALYZE ${t}`)));

    // Google + Facebook OAuth columns
    await pool.query(`
      ALTER TABLE users 
      ADD COLUMN IF NOT EXISTS google_id VARCHAR(255) UNIQUE,
      ADD COLUMN IF NOT EXISTS facebook_id VARCHAR(255) UNIQUE,
      ADD COLUMN IF NOT EXISTS oauth_provider VARCHAR(20) DEFAULT 'local',
      ADD COLUMN IF NOT EXISTS avatar_url TEXT,
      ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT FALSE
    `);
    await pool.query(`ALTER TABLE users ALTER COLUMN password DROP NOT NULL`);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_users_facebook_id ON users(facebook_id)`,
    );
    await pool.query(
      `UPDATE users SET oauth_provider = 'local' WHERE oauth_provider IS NULL`,
    );

    // Password reset columns (moved from authController IIFE)
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS password_reset_token VARCHAR(64),
      ADD COLUMN IF NOT EXISTS password_reset_expires TIMESTAMPTZ
    `);

    // Email verification columns (S11)
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS email_verify_token VARCHAR(64),
      ADD COLUMN IF NOT EXISTS email_verify_expires TIMESTAMPTZ
    `);

    // Materials table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS materials (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        file_url TEXT NOT NULL,
        file_type VARCHAR(20) DEFAULT 'pdf',
        category VARCHAR(50) NOT NULL,
        subject VARCHAR(100),
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      ALTER TABLE materials
      ADD COLUMN IF NOT EXISTS topic VARCHAR(100),
      ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS vip_tier VARCHAR(20) DEFAULT 'basic',
      ADD COLUMN IF NOT EXISTS content_text TEXT,
      ADD COLUMN IF NOT EXISTS content_html TEXT,
      ADD COLUMN IF NOT EXISTS content_source VARCHAR(30) DEFAULT 'file',
      ADD COLUMN IF NOT EXISTS content_meta JSONB DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS all_display_order INTEGER,
      ADD COLUMN IF NOT EXISTS allow_download BOOLEAN DEFAULT TRUE
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_materials_category ON materials(category)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_materials_subject ON materials(subject)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_materials_all_display_order
       ON materials(all_display_order ASC NULLS LAST, updated_at DESC)`,
    );
    await pool.query(`
      CREATE TABLE IF NOT EXISTS material_pdf_blobs (
        id SERIAL PRIMARY KEY,
        token VARCHAR(96) UNIQUE NOT NULL,
        original_name TEXT,
        mime_type VARCHAR(120) DEFAULT 'application/pdf',
        file_size BIGINT NOT NULL,
        data BYTEA NOT NULL,
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_material_pdf_blobs_token ON material_pdf_blobs(token)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_material_pdf_blobs_created_at ON material_pdf_blobs(created_at DESC)`,
    );
    const theorySeed = await seedLaunchTheoryMaterials(pool);
    if (!theorySeed.skipped && theorySeed.inserted > 0) {
      console.log(`✅ Seeded ${theorySeed.inserted} launch theory materials`);
    }

    // Roadmap milestones managed by admin
    await pool.query(`
      CREATE TABLE IF NOT EXISTS roadmap_milestones (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT NOT NULL,
        min_attempts INTEGER NOT NULL DEFAULT 0,
        min_avg_score NUMERIC(4,2) NOT NULL DEFAULT 0,
        icon VARCHAR(80) DEFAULT 'FiTarget',
        color VARCHAR(80) DEFAULT 'bg-indigo-500',
        sort_order INTEGER NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(sort_order)
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_roadmap_milestones_active_order ON roadmap_milestones(is_active, sort_order)`,
    );
    await pool.query(`
      INSERT INTO roadmap_milestones (title, description, min_attempts, min_avg_score, icon, color, sort_order)
      VALUES
        ('Khởi đầu vững chắc', 'Hoàn thành bài đánh giá năng lực đầu vào.', 1, 0, 'FaFlagCheckered', 'bg-green-500', 1),
        ('Vượt chướng ngại vật', 'Ôn tập kiến thức nền tảng (Yêu cầu: giải 5 đề).', 5, 0, 'FaMountain', 'bg-blue-500', 2),
        ('Tăng tốc chạy lướt', 'Luyện đề vận dụng cao (Yêu cầu: giải 15 đề, điểm TB >= 6.0).', 15, 6.0, 'FaRunning', 'bg-orange-500', 3),
        ('Về đích huy hoàng', 'Thi thử áp lực phòng VIP (Yêu cầu: giải 30 đề, điểm TB >= 8.0).', 30, 8.0, 'FaTrophy', 'bg-purple-500', 4)
      ON CONFLICT (sort_order) DO UPDATE
      SET title = EXCLUDED.title,
          description = EXCLUDED.description,
          min_attempts = EXCLUDED.min_attempts,
          min_avg_score = EXCLUDED.min_avg_score,
          icon = EXCLUDED.icon,
          color = EXCLUDED.color,
          updated_at = CURRENT_TIMESTAMP
    `);

    // AI Insights table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_insights (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        insight_type VARCHAR(50) NOT NULL,
        data JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_ai_insights_user ON ai_insights(user_id, created_at DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_ai_insights_type ON ai_insights(insight_type)`,
    );

    // JWT Token Blacklist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS token_blacklist (
        id          SERIAL PRIMARY KEY,
        token_jti   VARCHAR(255) UNIQUE NOT NULL,
        user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
        expires_at  TIMESTAMP NOT NULL,
        created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_token_blacklist_jti ON token_blacklist(token_jti)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_token_blacklist_expires ON token_blacklist(expires_at)`,
    );

    await pool.query(`
      CREATE TABLE IF NOT EXISTS admin_mfa_settings (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        totp_secret_encrypted TEXT,
        pending_secret_encrypted TEXT,
        backup_codes_hash JSONB NOT NULL DEFAULT '[]'::jsonb,
        totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        confirmed_at TIMESTAMPTZ,
        last_totp_step BIGINT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_mfa_enabled
      ON admin_mfa_settings(totp_enabled)
      WHERE totp_enabled = TRUE
    `);

    // Notifications
    await pool.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id           SERIAL PRIMARY KEY,
        recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        actor_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
        type         VARCHAR(30) NOT NULL,
        post_id      INTEGER REFERENCES posts(id) ON DELETE CASCADE,
        comment_id   INTEGER,
        is_read      BOOLEAN DEFAULT false,
        created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, is_read, created_at DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_notifications_post ON notifications(post_id)`,
    );
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        last_sent_at TIMESTAMPTZ,
        last_error TEXT
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active ON push_subscriptions(user_id, is_active)`,
    );
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mobile_push_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        platform VARCHAR(20) NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        last_sent_at TIMESTAMPTZ,
        last_error TEXT
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_mobile_push_tokens_user_active ON mobile_push_tokens(user_id, is_active)`,
    );
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_reminder_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reminder_key TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (user_id, reminder_key)
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_push_reminder_logs_key ON push_reminder_logs(reminder_key)`,
    );

    // RBAC foundation (Day 3): roles, permissions, assignments
    await pool.query(`
      CREATE TABLE IF NOT EXISTS roles (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        is_system BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS permissions (
        id SERIAL PRIMARY KEY,
        code VARCHAR(100) UNIQUE NOT NULL,
        name VARCHAR(120) NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS role_permissions (
        role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (role_id, permission_id)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_roles (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, role_id)
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON user_roles(role_id)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_roles_code ON roles(code)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_permissions_code ON permissions(code)`,
    );

    await pool.query(`
      INSERT INTO permissions (code, name, description)
      VALUES
        ('admin.dashboard.view', 'Admin Dashboard View', 'Truy cập dashboard quản trị tổng quan'),
        ('admin.super', 'Super Admin Control', 'Phân quyền và giám sát admin khác'),
        ('system.manage', 'System Management', 'Toàn quyền quản trị hệ thống'),
        ('users.manage', 'User Management', 'Quản lý người dùng và vai trò'),
        ('forum.manage', 'Forum Moderation', 'Kiểm duyệt/xóa bài viết forum'),
        ('forum.post_as_admin', 'Forum Official Posting', 'Đăng bài chính thức dưới danh nghĩa admin'),
        ('roadmap.manage', 'Roadmap Management', 'Quản trị lộ trình học tập'),
        ('exams.manage', 'Exam Management', 'Quản lý đề thi và lịch thi phòng thi'),
        ('content.manage', 'Content Management', 'Quản lý tài liệu, từ vựng, media admin'),
        ('reports.view', 'Report Center View', 'Xem danh sách và chi tiết báo cáo, góp ý, hỗ trợ'),
        ('reports.manage', 'Report Center Manage', 'Phân công và xử lý báo cáo, góp ý, hỗ trợ'),
        ('risk_center.view', 'Risk Center View', 'Xem Risk Center tổng quan'),
        ('risk_center.manage', 'Risk Center Manage', 'Thao tác xử lý case trong Risk Center')
      ON CONFLICT (code) DO UPDATE
      SET name = EXCLUDED.name,
          description = EXCLUDED.description
    `);

    await pool.query(`
      INSERT INTO roles (code, name, description, is_system)
      VALUES
        ('super_admin', 'Super Admin', 'Quản trị viên tổng hệ thống', TRUE),
        ('user_admin', 'User Admin', 'Quản trị người dùng', TRUE),
        ('forum_admin', 'Forum Admin', 'Quản trị forum', TRUE),
        ('roadmap_admin', 'Roadmap Admin', 'Quản trị lộ trình', TRUE),
        ('exam_admin', 'Exam Admin', 'Quản trị đề thi và phòng thi', TRUE),
        ('content_admin', 'Content Admin', 'Quản trị nội dung', TRUE),
        ('report_admin', 'Report Admin', 'Quản trị báo cáo, góp ý và hỗ trợ người dùng', TRUE),
        ('student', 'Student', 'Người dùng học tập mặc định', TRUE)
      ON CONFLICT (code) DO UPDATE
      SET name = EXCLUDED.name,
          description = EXCLUDED.description,
          is_system = EXCLUDED.is_system,
          updated_at = CURRENT_TIMESTAMP
    `);

    const rolePermissions = {
      super_admin: [
        "admin.dashboard.view",
        "admin.super",
        "system.manage",
        "users.manage",
        "forum.manage",
        "forum.post_as_admin",
        "roadmap.manage",
        "exams.manage",
        "content.manage",
        "reports.view",
        "reports.manage",
        "risk_center.view",
        "risk_center.manage",
      ],
      user_admin: ["admin.dashboard.view", "users.manage"],
      forum_admin: ["admin.dashboard.view", "forum.manage", "forum.post_as_admin"],
      roadmap_admin: ["admin.dashboard.view", "roadmap.manage"],
      exam_admin: ["admin.dashboard.view", "exams.manage"],
      content_admin: ["admin.dashboard.view", "content.manage"],
      report_admin: ["admin.dashboard.view", "reports.view", "reports.manage"],
      student: [],
    };

    for (const [roleCode, permissionCodes] of Object.entries(rolePermissions)) {
      if (permissionCodes.length === 0) continue;
      await pool.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT r.id, p.id
         FROM roles r
         JOIN permissions p ON p.code = ANY($2::text[])
         WHERE r.code = $1
         ON CONFLICT (role_id, permission_id) DO NOTHING`,
        [roleCode, permissionCodes],
      );
    }

    // Backfill: chỉ gán super_admin nếu user admin chưa có bất kỳ admin role nào khác
    await pool.query(`
      INSERT INTO user_roles (user_id, role_id, assigned_by)
      SELECT u.id, r.id, NULL
      FROM users u
      JOIN roles r ON r.code = CASE WHEN u.role = 'admin' THEN 'super_admin' ELSE 'student' END
      WHERE NOT EXISTS (
        SELECT 1 FROM user_roles ur2
        JOIN roles r2 ON r2.id = ur2.role_id
        WHERE ur2.user_id = u.id
          AND r2.code = ANY(ARRAY['super_admin','user_admin','exam_admin','content_admin','forum_admin','roadmap_admin','report_admin'])
      )
      ON CONFLICT (user_id, role_id) DO NOTHING
    `);

    await pool.query(`
      CREATE OR REPLACE FUNCTION sync_legacy_user_role_to_rbac()
      RETURNS TRIGGER AS $$
      DECLARE
        mapped_role_id INTEGER;
        has_module_role BOOLEAN;
        module_role_codes TEXT[] := ARRAY['user_admin','exam_admin','content_admin','forum_admin','roadmap_admin'];
      BEGIN
        -- Kiểm tra user đã có module-specific admin role chưa
        SELECT EXISTS (
          SELECT 1 FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = NEW.id AND r.code = ANY(module_role_codes)
        ) INTO has_module_role;

        IF NEW.role = 'admin' THEN
          IF NOT has_module_role THEN
            -- Chỉ gán super_admin nếu chưa có role module cụ thể
            SELECT id INTO mapped_role_id FROM roles WHERE code = 'super_admin';
            IF mapped_role_id IS NOT NULL THEN
              INSERT INTO user_roles (user_id, role_id, assigned_by)
              VALUES (NEW.id, mapped_role_id, NULL)
              ON CONFLICT (user_id, role_id) DO NOTHING;
            END IF;
          END IF;
          -- Xóa student role dù sao
          DELETE FROM user_roles
          WHERE user_id = NEW.id
            AND role_id IN (SELECT id FROM roles WHERE code = 'student');
        ELSE
          -- Downgrade về student: xóa hết admin roles
          SELECT id INTO mapped_role_id FROM roles WHERE code = 'student';
          IF mapped_role_id IS NOT NULL THEN
            INSERT INTO user_roles (user_id, role_id, assigned_by)
            VALUES (NEW.id, mapped_role_id, NULL)
            ON CONFLICT (user_id, role_id) DO NOTHING;
          END IF;
          DELETE FROM user_roles
          WHERE user_id = NEW.id
            AND role_id IN (
              SELECT id FROM roles
              WHERE code = ANY(ARRAY['super_admin'] || module_role_codes)
            );
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`DROP TRIGGER IF EXISTS trg_sync_legacy_user_role_to_rbac ON users`);
    await pool.query(`
      CREATE TRIGGER trg_sync_legacy_user_role_to_rbac
      AFTER INSERT OR UPDATE OF role ON users
      FOR EACH ROW
      EXECUTE FUNCTION sync_legacy_user_role_to_rbac()
    `);

    // ── VIP / Subscription ────────────────────────────────────────────────────
    // Thêm cột is_vip và vip_expires_at vào users (nếu chưa có)
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS is_vip BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS vip_expires_at TIMESTAMPTZ
    `);
    // Tạo function tự động reset VIP khi hết hạn (chạy qua trigger mỗi login)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_users_vip ON users(is_vip) WHERE is_vip = TRUE
    `);

    // Bảng transactions (giao dịch thanh toán)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transactions (
        id              SERIAL PRIMARY KEY,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount          BIGINT NOT NULL,
        payment_method  VARCHAR(30) DEFAULT 'momo',
        package_id      INTEGER REFERENCES vip_packages(id),
        package_duration INTEGER NOT NULL,
        package_name    VARCHAR(100),
        transaction_code VARCHAR(255) UNIQUE,
        status          VARCHAR(20) DEFAULT 'pending',
        payment_channel VARCHAR(50),
        trans_id        VARCHAR(100),
        raw_response    JSONB,
        paid_at         TIMESTAMP,
        vip_expires_at  TIMESTAMP,
        created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // Thêm cột mới nếu bảng đã tồn tại (cho môi trường dev đang chạy)
    await pool.query(`
      ALTER TABLE transactions
      ADD COLUMN IF NOT EXISTS package_id INTEGER REFERENCES vip_packages(id),
      ADD COLUMN IF NOT EXISTS package_name VARCHAR(100),
      ADD COLUMN IF NOT EXISTS payment_channel VARCHAR(50),
      ADD COLUMN IF NOT EXISTS trans_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS raw_response JSONB,
      ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS vip_expires_at TIMESTAMP
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, created_at DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_transactions_code ON transactions(transaction_code)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_transactions_idempotency_key ON transactions ((raw_response->>'idempotencyKey')) WHERE raw_response ? 'idempotencyKey'`,
    );

    // Exam schedule audit log (Ngày 11-12)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS exam_schedule_logs (
        id            SERIAL PRIMARY KEY,
        exam_id       INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        changed_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        changed_by_name VARCHAR(120),
        old_start_time TIMESTAMP,
        old_end_time   TIMESTAMP,
        new_start_time TIMESTAMP,
        new_end_time   TIMESTAMP,
        reason        TEXT,
        changed_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exam_schedule_logs_exam ON exam_schedule_logs(exam_id, changed_at DESC)`,
    );

    // Ngày 14: allow_download cho đề thi + subscription_tier cho users
    await pool.query(`
      ALTER TABLE exams
      ADD COLUMN IF NOT EXISTS allow_download BOOLEAN DEFAULT FALSE
    `);
    await pool.query(`
      ALTER TABLE exams
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS delete_reason TEXT,
      ADD COLUMN IF NOT EXISTS delete_requested_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS delete_requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS delete_request_reason TEXT,
      ADD COLUMN IF NOT EXISTS deletion_status VARCHAR(30) DEFAULT 'none'
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exams_deleted_at ON exams(deleted_at)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_exams_deletion_status ON exams(deletion_status)`,
    );
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS subscription_tier VARCHAR(20) DEFAULT 'basic',
      ADD COLUMN IF NOT EXISTS vip_package_id INTEGER,
      ADD COLUMN IF NOT EXISTS vip_allowed_subjects TEXT[] DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS full_name_edit VARCHAR(255)
    `);
    // Sync legacy basic tier without ever downgrading active premium users
    await pool.query(`
      UPDATE users
      SET subscription_tier = 'vip'
      WHERE is_vip = TRUE
        AND (vip_expires_at IS NULL OR vip_expires_at > NOW())
        AND (subscription_tier IS NULL OR subscription_tier = 'basic')
    `);

    // Add user_agent column to user_activities if missing
    await pool.query(`
      ALTER TABLE user_activities
      ADD COLUMN IF NOT EXISTS user_agent TEXT
    `);

    // ── Device Session Management ──────────────────────────────────────────────
    // Track active sessions per device for VIP/Premium device limits
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        id            SERIAL PRIMARY KEY,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        jti           VARCHAR(64) UNIQUE NOT NULL,
        device_info   VARCHAR(500),
        device_type   VARCHAR(20) NOT NULL DEFAULT 'desktop',
        ip_address    VARCHAR(45),
        user_agent    TEXT,
        last_active   TIMESTAMPTZ DEFAULT NOW(),
        expires_at    TIMESTAMPTZ NOT NULL,
        created_at    TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, last_active DESC)`,
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_sessions_jti ON user_sessions(jti)`,
    );
    await pool.query(`
      ALTER TABLE user_sessions
      ADD COLUMN IF NOT EXISTS device_type VARCHAR(20) NOT NULL DEFAULT 'desktop'
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user_type_active
      ON user_sessions(user_id, device_type, expires_at, last_active DESC)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_maintenance_events (
        event_key VARCHAR(120) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const forceLogoutEventKey = "force_logout_auth_ui_2026_07_05";
    const forceLogoutApplied = await pool.query(
      `SELECT 1
       FROM app_maintenance_events
       WHERE event_key = $1
       LIMIT 1`,
      [forceLogoutEventKey],
    );

    if (forceLogoutApplied.rows.length === 0) {
      const revoked = await pool.query(`
        WITH removed AS (
          DELETE FROM user_sessions
          WHERE expires_at > NOW()
          RETURNING jti, user_id, expires_at
        ),
        blacklisted AS (
          INSERT INTO token_blacklist (token_jti, user_id, expires_at)
          SELECT jti, user_id, expires_at
          FROM removed
          ON CONFLICT (token_jti) DO NOTHING
          RETURNING 1
        )
        SELECT
          (SELECT COUNT(*)::int FROM removed) AS revoked_count,
          (SELECT COUNT(*)::int FROM blacklisted) AS blacklisted_count
      `);
      const result = revoked.rows[0] || {};
      console.log(
        `Force logout event applied: revoked ${result.revoked_count || 0} active sessions, blacklisted ${result.blacklisted_count || 0} tokens.`,
      );
      await pool.query(
        `INSERT INTO app_maintenance_events (event_key)
         VALUES ($1)
         ON CONFLICT (event_key) DO NOTHING`,
        [forceLogoutEventKey],
      );
    }

    // Subscription tier device limits
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS max_devices INTEGER DEFAULT 1
    `);

    // Video giải đề chi tiết (Premium feature)
    await pool.query(`
      ALTER TABLE exams
      ADD COLUMN IF NOT EXISTS solution_video_url TEXT,
      ADD COLUMN IF NOT EXISTS solution_description TEXT,
      ADD COLUMN IF NOT EXISTS shuffle_mode BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS vip_tier VARCHAR(20) DEFAULT 'basic'
    `);
    await pool.query(`
      UPDATE exams
      SET allow_download = CASE
        WHEN COALESCE(is_premium, FALSE) = FALSE
         AND COALESCE(vip_tier, 'basic') = 'basic'
        THEN TRUE
        ELSE FALSE
      END
      WHERE allow_download IS DISTINCT FROM CASE
        WHEN COALESCE(is_premium, FALSE) = FALSE
         AND COALESCE(vip_tier, 'basic') = 'basic'
        THEN TRUE
        ELSE FALSE
      END
    `);

    // VIP tier for materials
    await pool.query(`
      ALTER TABLE materials
      ADD COLUMN IF NOT EXISTS vip_tier VARCHAR(20) DEFAULT 'basic'
    `);

    // VIP packages management
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vip_packages (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        tier VARCHAR(20) NOT NULL DEFAULT 'vip',
        duration_days INTEGER NOT NULL,
        price INTEGER NOT NULL DEFAULT 0,
        subject_prices JSONB DEFAULT '{}',
        subject_original_prices JSONB DEFAULT '{}',
        allowed_subjects TEXT[] DEFAULT '{}',
        requires_subject_choice BOOLEAN DEFAULT FALSE,
        description TEXT,
        features TEXT[] DEFAULT '{}',
        is_active BOOLEAN DEFAULT TRUE,
        sort_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Add tier column if missing
    await pool.query(`
      ALTER TABLE vip_packages
      ADD COLUMN IF NOT EXISTS tier VARCHAR(20) DEFAULT 'vip',
      ADD COLUMN IF NOT EXISTS original_price INTEGER,
      ADD COLUMN IF NOT EXISTS price_note TEXT,
      ADD COLUMN IF NOT EXISTS original_price_note TEXT,
      ADD COLUMN IF NOT EXISTS subject_prices JSONB DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS subject_original_prices JSONB DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS allowed_subjects TEXT[] DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS requires_subject_choice BOOLEAN DEFAULT FALSE
    `);

    // Ensure user_vip_entitlements schema exists idempotently on every boot
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_vip_entitlements (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        package_id INTEGER REFERENCES vip_packages(id),
        transaction_id INTEGER REFERENCES transactions(id),
        tier VARCHAR(20) NOT NULL DEFAULT 'vip',
        allowed_subjects TEXT[] NOT NULL DEFAULT '{}',
        starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ,
        source VARCHAR(30) NOT NULL DEFAULT 'payment',
        is_active BOOLEAN NOT NULL DEFAULT true,
        external_ref VARCHAR(160),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_user_vip_entitlements_active
      ON user_vip_entitlements(user_id, expires_at)
      WHERE is_active = true
    `);

    // Guard one-time 035/036 VIP package seed & backfill via app_maintenance_events
    // so admin edits to packages and custom paid packages are never overwritten on boot.
    const vipSeed035Key = "vip_packages_seed_035_v1";
    const vipSeed035Applied = await pool.query(
      `SELECT 1 FROM app_maintenance_events WHERE event_key = $1 LIMIT 1`,
      [vipSeed035Key],
    );
    if (vipSeed035Applied.rows.length === 0) {
      const existingDefaults = await pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM vip_packages
         WHERE name IN ('Premium', 'Gói Tự Nhiên', 'Gói Xã Hội', 'Gói Mini')`,
      );
      if ((existingDefaults.rows[0]?.cnt || 0) < 4) {
        const pkgCount = await pool.query('SELECT COUNT(*)::int FROM vip_packages');
        if (pkgCount.rows[0].count === 0) {
          await pool.query(`
            INSERT INTO vip_packages (name, tier, duration_days, price, original_price, price_note, original_price_note, description, features, sort_order) VALUES
            ('Premium', 'premium', 90, 866000, 900000, NULL, NULL, 'Truy cập full 6 môn: Toán, Vật Lý, Hoá học, Tiếng Trung Tự Nhiên, Tiếng Trung Xã Hội', ARRAY['Truy cập toàn bộ đề, đáp án và lời giải chi tiết của tất cả các môn', 'Truy cập toàn bộ Từ vựng và Lý thuyết của tất cả các môn học', 'Giải đề CSCA mới nhất', 'Tải về tài liệu liên quan', 'Xem lại lịch sử làm bài và đáp án chi tiết', 'AI phân tích lỗi sai, đáp án và đề xuất lộ trình học bổ sung'], 1),
            ('Gói Tự Nhiên', 'vip', 90, 488000, 550000, NULL, NULL, 'Tiếng Trung Tự Nhiên + Toán + Lý/Hoá', ARRAY['Truy cập toàn bộ đề, đáp án và lời giải chi tiết của Toán + TTTN + Lý/Hoá', 'Truy cập toàn bộ Từ vựng và Lý thuyết của Toán + TTTN + Lý/Hoá', 'Giải đề CSCA mới nhất của Toán + TTTN + Lý/Hoá', 'Tải về tài liệu liên quan đến Toán + TTTN + Lý/Hoá', 'Xem lại lịch sử làm bài và đáp án chi tiết', 'AI phân tích lỗi sai, đáp án và đề xuất lộ trình học bổ sung'], 2),
            ('Gói Xã Hội', 'vip', 90, 333000, 400000, NULL, NULL, 'Tiếng Trung Xã Hội + Toán', ARRAY['Truy cập toàn bộ đề, đáp án và lời giải chi tiết của Toán và TTXH', 'Truy cập toàn bộ Từ vựng và Lý thuyết của Toán và TTXH', 'Giải đề CSCA mới nhất của Toán và TTXH', 'Tải về tài liệu liên quan đến Toán và TTXH', 'Xem lại lịch sử làm bài và đáp án chi tiết', 'AI phân tích lỗi sai, đáp án và đề xuất lộ trình học bổ sung'], 3),
            ('Gói Mini', 'vip', 90, 188000, 200000, '188.000đ môn Toán / 122.000đ môn Vật Lý hoặc Hoá', '200.000đ môn Toán / 150.000đ môn Vật Lý hoặc Hoá', '1 trong 3 môn Toán / Lý / Hoá', ARRAY['Truy cập các đề miễn phí trên web', 'Download tài liệu có hạn', 'Hỏi trên diễn đàn', 'Xem lại lịch sử làm bài', 'Truy cập Lý thuyết và Từ vựng có hạn'], 4)
          `);
        }
        const m035Path = path.resolve(__dirname, "../../../database/migrations/035_upsert_3_month_vip_packages.sql");
        if (fs.existsSync(m035Path)) {
          await pool.query(fs.readFileSync(m035Path, "utf8"));
        }
      }
      await pool.query(
        `INSERT INTO app_maintenance_events (event_key) VALUES ($1) ON CONFLICT (event_key) DO NOTHING`,
        [vipSeed035Key],
      );
    }

    const vipBackfill036Key = "vip_entitlements_backfill_036_v1";
    const vipBackfill036Applied = await pool.query(
      `SELECT 1 FROM app_maintenance_events WHERE event_key = $1 LIMIT 1`,
      [vipBackfill036Key],
    );
    if (vipBackfill036Applied.rows.length === 0) {
      const existingEntitlements = await pool.query(`SELECT COUNT(*)::int AS cnt FROM user_vip_entitlements`);
      if ((existingEntitlements.rows[0]?.cnt || 0) === 0) {
        const m036Path = path.resolve(__dirname, "../../../database/migrations/036_vip_package_entitlements.sql");
        if (fs.existsSync(m036Path)) {
          await pool.query(fs.readFileSync(m036Path, "utf8"));
        }
      }
      await pool.query(
        `INSERT INTO app_maintenance_events (event_key) VALUES ($1) ON CONFLICT (event_key) DO NOTHING`,
        [vipBackfill036Key],
      );
    }

    // VIP features comparison table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vip_features_comparison (
        id SERIAL PRIMARY KEY,
        feature_name VARCHAR(255) NOT NULL,
        basic_has BOOLEAN DEFAULT FALSE,
        vip_has BOOLEAN DEFAULT FALSE,
        premium_has BOOLEAN DEFAULT FALSE,
        sort_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Add basic_has column if missing (for existing tables)
    await pool.query(`
      ALTER TABLE vip_features_comparison
      ADD COLUMN IF NOT EXISTS basic_has BOOLEAN DEFAULT FALSE
    `);

    // Seed default VIP features comparison if none exist
    const featureCount2 = await pool.query('SELECT COUNT(*)::int FROM vip_features_comparison');
    if (featureCount2.rows[0].count === 0) {
      await pool.query(`
        INSERT INTO vip_features_comparison (feature_name, basic_has, vip_has, premium_has, sort_order) VALUES
        ('Đề thi miễn phí', TRUE, TRUE, TRUE, 1),
        ('Giải đề chi tiết', FALSE, TRUE, TRUE, 2),
        ('Đề thi VIP', FALSE, TRUE, TRUE, 3),
        ('Đề thi Pre', FALSE, FALSE, TRUE, 4),
        ('Phân tích kết quả bằng AI', FALSE, FALSE, TRUE, 5),
        ('Video giải đề độc quyền', FALSE, FALSE, TRUE, 6),
        ('Tư vấn trực tiếp 1-1', FALSE, FALSE, TRUE, 7),
        ('Hỗ trợ ưu tiên', FALSE, TRUE, TRUE, 8),
        ('Thống kê học tập nâng cao', FALSE, TRUE, TRUE, 9),
        ('Lộ trình cá nhân hóa', FALSE, FALSE, TRUE, 10)
      `);
    }

    // ── Fix chk_question_type constraint to include all question types ──────────
    await pool.query(`
      DO $$
      BEGIN
          IF EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chk_question_type'
              AND conrelid = 'questions'::regclass
          ) THEN
              ALTER TABLE questions DROP CONSTRAINT chk_question_type;
          END IF;
          IF EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chk_question_type_v2'
              AND conrelid = 'questions'::regclass
          ) THEN
              ALTER TABLE questions DROP CONSTRAINT chk_question_type_v2;
          END IF;
      EXCEPTION WHEN OTHERS THEN
          RAISE NOTICE 'Constraint drop skipped: %', SQLERRM;
      END $$;
    `);
    await pool.query(`
      ALTER TABLE questions ADD CONSTRAINT chk_question_type
        CHECK (question_type IN (
          'single_choice',
          'fill_blank_pool',
          'fill_blank_item',
          'reading_passage',
          'reading_item',
          'true_false',
          'essay',
          'translation'
        ))
    `);

    // ── Giai đoạn 1: User Retention (Streak & Daily Quests) ───────────────────
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS current_streak INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS longest_streak INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS last_active_date DATE,
      ADD COLUMN IF NOT EXISTS coins INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS exp INTEGER DEFAULT 0
    `);

    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS terms_version VARCHAR(30),
      ADD COLUMN IF NOT EXISTS privacy_version VARCHAR(30)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_quests (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        quest_type VARCHAR(50) NOT NULL, -- 'do_exam', 'login', 'share'
        target INTEGER NOT NULL DEFAULT 1,
        progress INTEGER NOT NULL DEFAULT 0,
        is_completed BOOLEAN DEFAULT FALSE,
        reward_coins INTEGER DEFAULT 10,
        date DATE DEFAULT CURRENT_DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, quest_type, date)
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS idx_user_quests_user_date ON user_quests(user_id, date)`
    );

    const gamificationMigrationFiles = [
      "028_gamification_wallet_rank.sql",
      "029_external_arcade_games.sql",
      "030_backfill_coin_ledger.sql",
      "031_add_question_category.sql",
      "032_upsert_light_external_games.sql",
      "033_upsert_hot_external_games.sql",
      "034_replace_relaxing_external_games.sql",
      "042_risk_center_foundation.sql",
      "043_risk_center_phase_b_c.sql",
      "044_risk_center_phase_d.sql",
      "045_device_session_type_limits.sql",
      "046_device_login_requests.sql",
      "051_device_replacement_hardening.sql",
      "052_admin_user_notifications.sql",
      "056_email_deliverability_controls.sql",
      "057_pdf_mock_exam_workspace.sql",
      "058_auth_challenge_hardening.sql",
      "059_vocabulary_search_performance.sql",
      "063_topic_practice_solution_files.sql",
      "064_pdf_language_variants.sql",
      "065_study_station_and_room_chats.sql",
      "066_pdf_answer_keys_by_language.sql",
      "071_remove_trailing_empty_question_markers.sql",
      "072_paid_device_policy.sql",
      "073_topic_practice_exam_classification.sql",
      "074_admin_report_center.sql",
      "20261217_report_mail_events.sql",
      "075_report_admin_rbac.sql",
      "084_performance_indexes.sql",
      "20260714_create_seo_blog_posts.sql",
      "20260714_create_seo_blog_ideas.sql",
      "20260714_remove_seo_blog_bold_markers.sql",
      "20261212_pending_vip_grants.sql",
      "20261219_vip_device_mail_hardening.sql",
    ];
    for (const filename of gamificationMigrationFiles) {
      const migrationPath = path.resolve(
        __dirname,
        `../../../database/migrations/${filename}`,
      );
      if (fs.existsSync(migrationPath)) {
        await pool.query(fs.readFileSync(migrationPath, "utf8"));
      }
    }

    // Ensure course_reviews table exists whenever courses schema is present
    const coursesTableCheck = await pool.query(
      `SELECT to_regclass('courses') IS NOT NULL AS has_courses`,
    );
    if (coursesTableCheck.rows[0]?.has_courses) {
      const reviewsMigrationPath = path.resolve(
        __dirname,
        "../../../database/migrations/083_course_reviews.sql",
      );
      if (fs.existsSync(reviewsMigrationPath)) {
        await pool.query(fs.readFileSync(reviewsMigrationPath, "utf8"));
      }
    }

    console.log(
      `✅ Database ready (migrations + indexes + analyze in ${Date.now() - start}ms)`,
    );
  } catch (error) {
    console.error("❌ Database optimization error:", error.message);
  }
}

module.exports = { runOptimizations };
