const pool = require('../config/database');

class Post {
  // Get all posts for feed with user info, like count, comment count
  static async getAll(limit = 20, offset = 0, currentUserId = null) {
    const query = `
      SELECT 
        p.id, p.user_id, p.content, p.image_url, p.post_type, p.is_official, p.created_at, p.updated_at,
        CASE WHEN u.under16 THEN 'Học viên' ELSE u.full_name END as author_name,
        CASE WHEN NOT u.under16 THEN u.avatar END as author_avatar,
        u.role as author_role,
        u.is_vip as author_is_vip,
        COUNT(DISTINCT pl.id)::int as like_count,
        COUNT(DISTINCT pc.id)::int as comment_count,
        ${currentUserId ? `EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = $3) as is_liked` : 'false as is_liked'}
      FROM posts p
      INNER JOIN users u ON p.user_id = u.id
      LEFT JOIN post_likes pl ON p.id = pl.post_id
      LEFT JOIN post_comments pc ON p.id = pc.post_id
      WHERE p.moderation_status = 'approved'
      GROUP BY p.id, u.id
      ORDER BY p.created_at DESC
      LIMIT $1 OFFSET $2
    `;

    const params = currentUserId ? [limit, offset, currentUserId] : [limit, offset];
    const result = await pool.query(query, params);
    return result.rows;
  }

  // Create new post
  static async create(userId, content, imageUrl = null, options = {}) {
    const postType = options.postType || 'community';
    const isOfficial = options.isOfficial === true;
    const query = `
      INSERT INTO posts (user_id, content, image_url, post_type, is_official)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;
    const result = await pool.query(query, [userId, content, imageUrl, postType, isOfficial]);
    return result.rows[0];
  }

  // Get post by ID
  static async getById(postId, currentUserId = null) {
    const query = `
      SELECT 
        p.id, p.user_id, p.content, p.image_url, p.post_type, p.is_official, p.created_at, p.updated_at,
        CASE WHEN u.under16 THEN 'Học viên' ELSE u.full_name END as author_name,
        CASE WHEN NOT u.under16 THEN u.avatar END as author_avatar,
        u.role as author_role,
        u.is_vip as author_is_vip,
        COUNT(DISTINCT pl.id)::int as like_count,
        COUNT(DISTINCT pc.id)::int as comment_count,
        ${currentUserId ? `EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = $2) as is_liked` : 'false as is_liked'}
      FROM posts p
      INNER JOIN users u ON p.user_id = u.id
      LEFT JOIN post_likes pl ON p.id = pl.post_id
      LEFT JOIN post_comments pc ON p.id = pc.post_id
      WHERE p.id = $1 AND p.moderation_status = 'approved'
      GROUP BY p.id, u.id
    `;
    const params = currentUserId ? [postId, currentUserId] : [postId];
    const result = await pool.query(query, params);
    return result.rows[0];
  }

  // Delete post (owner only)
  static async delete(postId, userId) {
    const query = 'DELETE FROM posts WHERE id = $1 AND user_id = $2 RETURNING *';
    const result = await pool.query(query, [postId, userId]);
    return result.rows[0];
  }

  // Update post (owner only)
  static async update(postId, userId, content, imageUrl = null) {
    const query = `
      UPDATE posts 
      SET content = $1, image_url = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $3 AND user_id = $4
      RETURNING *
    `;
    const result = await pool.query(query, [content, imageUrl, postId, userId]);
    return result.rows[0];
  }

  // Like post — insert then count (sequential to avoid CTE snapshot issue)
  static async like(postId, userId) {
    await pool.query(
      `INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT (post_id, user_id) DO NOTHING`,
      [postId, userId]
    );
    const result = await pool.query(
      `SELECT COUNT(*)::int AS like_count FROM post_likes WHERE post_id = $1`,
      [postId]
    );
    return result.rows[0].like_count;
  }

  // Unlike post — delete then count (sequential to avoid CTE snapshot issue)
  static async unlike(postId, userId) {
    await pool.query(
      `DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2`,
      [postId, userId]
    );
    const result = await pool.query(
      `SELECT COUNT(*)::int AS like_count FROM post_likes WHERE post_id = $1`,
      [postId]
    );
    return result.rows[0].like_count;
  }

  // Get like count (kept for backward compatibility)
  static async getLikeCount(postId) {
    const query = 'SELECT COUNT(*) as count FROM post_likes WHERE post_id = $1';
    const result = await pool.query(query, [postId]);
    return parseInt(result.rows[0].count);
  }

  // Get comments for post
  static async getComments(postId, currentUserId = null) {
    const query = `
      SELECT 
        pc.id, pc.post_id, pc.user_id, pc.content, pc.parent_id, pc.reply_to_user_id, pc.created_at,
        CASE WHEN u.under16 THEN 'Học viên' ELSE u.full_name END as author_name,
        CASE WHEN NOT u.under16 THEN u.avatar END as author_avatar,
        u.role as author_role,
        u.is_vip as author_is_vip,
        CASE WHEN ru.under16 THEN 'Học viên' ELSE ru.full_name END as reply_to_user_name,
        COUNT(DISTINCT cl.id)::int as like_count,
        ${currentUserId ? `EXISTS(SELECT 1 FROM comment_likes WHERE comment_id = pc.id AND user_id = $2) as is_liked` : 'false as is_liked'}
      FROM post_comments pc
      INNER JOIN users u ON pc.user_id = u.id
      LEFT JOIN users ru ON pc.reply_to_user_id = ru.id
      LEFT JOIN comment_likes cl ON pc.id = cl.comment_id
      WHERE pc.post_id = $1 AND EXISTS (SELECT 1 FROM posts WHERE id = pc.post_id AND moderation_status = 'approved')
      GROUP BY pc.id, u.id, ru.id
      ORDER BY pc.created_at ASC
    `;
    const params = currentUserId ? [postId, currentUserId] : [postId];
    const result = await pool.query(query, params);
    return result.rows;
  }

  // Add comment
  static async addComment(postId, userId, content, parentId = null, replyToUserId = null) {
    const query = `
      WITH inserted AS (
        INSERT INTO post_comments (post_id, user_id, content, parent_id, reply_to_user_id)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
      )
      SELECT
        inserted.*,
        CASE WHEN u.under16 THEN 'Học viên' ELSE u.full_name END as author_name,
        CASE WHEN NOT u.under16 THEN u.avatar END as author_avatar,
        u.role as author_role,
        u.is_vip as author_is_vip,
        CASE WHEN ru.under16 THEN 'Học viên' ELSE ru.full_name END as reply_to_user_name,
        0::int as like_count,
        false as is_liked
      FROM inserted
      INNER JOIN users u ON inserted.user_id = u.id
      LEFT JOIN users ru ON inserted.reply_to_user_id = ru.id
    `;
    const result = await pool.query(query, [postId, userId, content, parentId, replyToUserId]);
    return result.rows[0];
  }

  // Like comment
  static async likeComment(commentId, userId) {
    await pool.query(
      `INSERT INTO comment_likes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT (comment_id, user_id) DO NOTHING`,
      [commentId, userId]
    );
    const result = await pool.query(
      `SELECT COUNT(*)::int AS like_count FROM comment_likes WHERE comment_id = $1`,
      [commentId]
    );
    return result.rows[0].like_count;
  }

  // Unlike comment
  static async unlikeComment(commentId, userId) {
    await pool.query(
      `DELETE FROM comment_likes WHERE comment_id = $1 AND user_id = $2`,
      [commentId, userId]
    );
    const result = await pool.query(
      `SELECT COUNT(*)::int AS like_count FROM comment_likes WHERE comment_id = $1`,
      [commentId]
    );
    return result.rows[0].like_count;
  }

  // Get comment count
  static async getCommentCount(postId) {
    const query = 'SELECT COUNT(*) as count FROM post_comments WHERE post_id = $1';
    const result = await pool.query(query, [postId]);
    return parseInt(result.rows[0].count);
  }
}

module.exports = Post;
