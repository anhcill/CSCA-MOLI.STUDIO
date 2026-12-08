const fs = require('fs');
const path = require('path');
const axios = require('axios');
const db = require('../config/database');
const aiConfig = require('../config/aiConfig');
const { callAdminExamAI } = require('./aiService');

const FIELDS = [
  'primary_keyword', 'secondary_keywords', 'search_intent', 'topic', 'title',
  'meta_title', 'slug', 'excerpt', 'meta_description', 'content',
  'cover_image', 'cover_image_alt', 'cover_image_source', 'cover_image_source_url',
  'category', 'tags', 'author', 'read_time', 'featured', 'status', 'scheduled_at', 'published_at',
];

const DEFAULT_SEO_MODELS = [
  'ag/gemini-4-hydrogen-high',
  'ag/gemini-4-carbon-medium',
  'ag/gemini-4-hydrogen-medium',
  'ag/gemini-3-flash',
];

const STATIC_INTERNAL_ROUTES = Object.freeze([
  { path: '/csca-la-gi', label: 'CSCA là gì - Tổng quan kỳ thi CSCA' },
  { path: '/on-thi-csca', label: 'Ôn thi CSCA' },
  { path: '/on-thi-csca-online', label: 'Ôn thi CSCA online' },
  { path: '/luyen-thi-csca', label: 'Luyện thi CSCA' },
  { path: '/thi-csca', label: 'Thông tin kỳ thi CSCA' },
  { path: '/de-thi-csca', label: 'Ngân hàng đề thi CSCA' },
  { path: '/de-thi-thu-csca', label: 'Đề thi thử CSCA mô phỏng' },
  { path: '/cac-mon-thi-csca', label: 'Các môn thi CSCA' },
  { path: '/on-thi-toan-csca', label: 'Ôn thi Toán CSCA' },
  { path: '/on-thi-vat-ly-csca', label: 'Ôn thi Vật lý CSCA' },
  { path: '/on-thi-hoa-csca', label: 'Ôn thi Hóa học CSCA' },
  { path: '/on-thi-tieng-trung-csca', label: 'Ôn thi Tiếng Trung CSCA' },
  { path: '/on-thi-tong-hop-csca', label: 'Ôn thi Tổng hợp CSCA' },
  { path: '/toan/de-mo-phong', label: 'Đề mô phỏng môn Toán CSCA' },
  { path: '/vat-ly/de-mo-phong', label: 'Đề mô phỏng môn Vật lý CSCA' },
  { path: '/hoa/de-mo-phong', label: 'Đề mô phỏng môn Hóa học CSCA' },
  { path: '/tiengtrung-tunhien/de-mo-phong', label: 'Đề mô phỏng Tiếng Trung Tự nhiên' },
  { path: '/tiengtrung-xahoi/de-mo-phong', label: 'Đề mô phỏng Tiếng Trung Xã hội' },
  { path: '/hoc-bong-du-hoc-trung-quoc', label: 'Học bổng du học Trung Quốc' },
  { path: '/du-hoc-trung-quoc', label: 'Cẩm nang du học Trung Quốc' },
  { path: '/lo-trinh-on-thi-csca', label: 'Lộ trình ôn thi CSCA' },
  { path: '/lo-trinh', label: 'Lộ trình học cá nhân hóa' },
  { path: '/tu-vung-csca', label: 'Từ vựng CSCA học thuật' },
  { path: '/tu-vung', label: 'Kho từ vựng tiếng Trung học thuật' },
  { path: '/tailieu', label: 'Kho tài liệu ôn thi CSCA' },
  { path: '/cong-thuc', label: 'Tổng hợp công thức Toán - Lý - Hóa CSCA' },
  { path: '/ly-thuyet', label: 'Hệ thống lý thuyết CSCA' },
  { path: '/cau-truc-de', label: 'Cấu trúc đề thi CSCA' },
  { path: '/giai-de-chi-tiet', label: 'Giải đề CSCA chi tiết' },
  { path: '/cau-hoi-thuong-gap', label: 'Câu hỏi thường gặp về CSCA' },
  { path: '/forum', label: 'Diễn đàn cộng đồng ôn thi CSCA' },
  { path: '/blog', label: 'Blog ôn thi CSCA & du học Trung Quốc' },
]);

const STATIC_ROUTE_SET = new Set(STATIC_INTERNAL_ROUTES.map((item) => item.path));

const VN_STOP_WORDS = new Set([
  'va', 'la', 'gi', 'cua', 'cho', 'voi', 'trong', 'tai', 'khi', 'tu', 'den', 'cac', 'nhung',
  'mot', 'nhu', 'the', 'nao', 'cach', 'huong', 'dan', 'chi', 'tiet', 'moi', 'nhat', 'day', 'du',
  've', 'hay', 'can', 'biet', 'nam', '2025', '2026', '2027', 'co', 'khong', 'duoc', 'de', 'theo',
]);

let cachedStaticBlogCatalog = null;

function topicImageLibrary() {
  try {
    const library = JSON.parse(process.env.SEO_BLOG_TOPIC_IMAGE_LIBRARY || '{}');
    return library && typeof library === 'object' ? library : {};
  } catch {
    return {};
  }
}

const normalizeVietnamese = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd');

const slugify = (value) =>
  normalizeVietnamese(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 180);

const words = (value) => String(value || '').trim().split(/\s+/).filter(Boolean).length;

const calculateReadTime = (content) => Math.max(1, Math.ceil(words(content) / 220));

function tokenizeForSimilarity(value) {
  return normalizeVietnamese(value)
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !VN_STOP_WORDS.has(token));
}

function keywordSimilarity(left, right) {
  const aNorm = normalizeVietnamese(left).trim();
  const bNorm = normalizeVietnamese(right).trim();
  if (!aNorm || !bNorm) return 0;
  if (aNorm === bNorm) return 1;

  const aTokens = new Set(tokenizeForSimilarity(aNorm));
  const bTokens = new Set(tokenizeForSimilarity(bNorm));
  if (!aTokens.size || !bTokens.size) return 0;

  let intersection = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) intersection += 1;
  }
  if (!intersection) return 0;

  const jaccard = intersection / (aTokens.size + bTokens.size - intersection);
  const dice = (2 * intersection) / (aTokens.size + bTokens.size);
  const minSize = Math.min(aTokens.size, bTokens.size);
  const maxSize = Math.max(aTokens.size, bTokens.size);
  const overlapMin = intersection / minSize;
  const lengthRatio = minSize / maxSize;
  const contained = aNorm.includes(bNorm) || bNorm.includes(aNorm);

  if (contained && minSize >= 3 && lengthRatio >= 0.65 && overlapMin >= 0.85) {
    return Math.max(dice, 0.85);
  }
  return Number(((jaccard * 0.45) + (dice * 0.55)).toFixed(3));
}

function loadStaticBlogCatalog(forceReload = false) {
  if (cachedStaticBlogCatalog && !forceReload) return cachedStaticBlogCatalog;

  const bySlug = new Map();
  const snapshotPath = path.resolve(__dirname, '../data/staticBlogCatalog.json');
  if (fs.existsSync(snapshotPath)) {
    try {
      const items = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item?.slug) bySlug.set(item.slug, item);
        }
      }
    } catch (error) {
      console.warn('SEO blog: failed to read staticBlogCatalog.json:', error.message);
    }
  }

  const frontendDir = path.resolve(__dirname, '../../../frontend/content/blog');
  if (fs.existsSync(frontendDir)) {
    try {
      for (const fileName of fs.readdirSync(frontendDir).filter((file) => file.endsWith('.json'))) {
        const raw = JSON.parse(fs.readFileSync(path.join(frontendDir, fileName), 'utf8'));
        const slug = String(raw?.slug || fileName.replace(/\.json$/, '')).trim();
        if (!slug) continue;
        bySlug.set(slug, {
          slug,
          title: String(raw?.title || slug),
          category: String(raw?.category || ''),
          tags: Array.isArray(raw?.tags) ? raw.tags : [],
        });
      }
    } catch (error) {
      console.warn('SEO blog: failed to scan frontend/content/blog:', error.message);
    }
  }

  cachedStaticBlogCatalog = [...bySlug.values()];
  return cachedStaticBlogCatalog;
}

function getSeoBlogModels(overrideModel) {
  const fromList = String(process.env.SEO_BLOG_AI_MODELS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const configured = [
    overrideModel,
    ...fromList,
    process.env.SEO_BLOG_AI_MODEL,
    aiConfig.adminExam?.reviewModel,
    aiConfig.adminExam?.model,
    ...DEFAULT_SEO_MODELS,
  ]
    .map((item) => String(item || '').trim())
    .filter(Boolean);

  return [...new Set(configured)];
}

async function publishDuePosts() {
  const { rows } = await db.query(
    `UPDATE seo_blog_posts SET status='published',published_at=COALESCE(published_at,scheduled_at,NOW()),updated_at=NOW()
     WHERE status='scheduled' AND scheduled_at IS NOT NULL AND scheduled_at<=NOW()
     RETURNING id`,
  );
  return rows.length;
}

function parseGeneratedJson(raw) {
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const candidates = [text];
  const objectStart = text.indexOf('{'), objectEnd = text.lastIndexOf('}');
  const arrayStart = text.indexOf('['), arrayEnd = text.lastIndexOf(']');
  if (objectStart >= 0 && objectEnd > objectStart) candidates.push(text.slice(objectStart, objectEnd + 1));
  if (arrayStart >= 0 && arrayEnd > arrayStart) candidates.push(text.slice(arrayStart, arrayEnd + 1));
  const escapeControlsInStrings = (value) => {
    let output = '', inString = false, escaped = false;
    for (const char of value) {
      if (inString && !escaped && char === '\n') { output += '\\n'; continue; }
      if (inString && !escaped && char === '\r') { output += '\\r'; continue; }
      if (inString && !escaped && char === '\t') { output += '\\t'; continue; }
      output += char;
      if (char === '"' && !escaped) inString = !inString;
      escaped = char === '\\' && !escaped;
      if (char !== '\\') escaped = false;
    }
    return output;
  };
  for (const candidate of candidates) {
    const clean = candidate.replace(/,\s*([}\]])/g, '$1');
    for (const version of [candidate, clean, escapeControlsInStrings(clean)]) {
      try { return JSON.parse(version); } catch {}
    }
  }
  throw Object.assign(new Error('AI returned invalid JSON'), { status: 502 });
}

function extractFaqCount(content) {
  const section = String(content || '').match(/##\s+(?:Câu hỏi thường gặp|FAQ)[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i)?.[1];
  if (!section) return 0;
  const matches = [...section.matchAll(/###\s+([^\n]+)\n([\s\S]*?)(?=\n###\s|$)/g)];
  return matches.filter((m) => m[1].trim() && m[2].trim().length >= 15).length;
}

function extractInternalLinks(content) {
  const links = [];
  const regex = /\[([^\]]+)\]\((\/[^)\s#?]*)(?:[?#][^)\s]*)?\)/g;
  let match;
  while ((match = regex.exec(String(content || ''))) !== null) {
    const cleanPath = match[2].replace(/\/+$/, '') || '/';
    links.push({ label: match[1], path: cleanPath, raw: match[0] });
  }
  return links;
}

async function getAllowedInternalPaths() {
  const allowed = new Set(STATIC_ROUTE_SET);
  const blogEntries = [];

  for (const item of loadStaticBlogCatalog()) {
    const fullPath = `/blog/${item.slug}`;
    allowed.add(fullPath);
    blogEntries.push({ path: fullPath, title: item.title, category: item.category });
  }

  try {
    const { rows } = await db.query(
      `SELECT slug, title, category FROM seo_blog_posts
       WHERE status='published' OR (status='scheduled' AND scheduled_at<=NOW())
       ORDER BY COALESCE(published_at, scheduled_at, created_at) DESC
       LIMIT 120`,
    );
    for (const row of rows) {
      if (!row?.slug) continue;
      const fullPath = `/blog/${row.slug}`;
      allowed.add(fullPath);
      if (!blogEntries.some((entry) => entry.path === fullPath)) {
        blogEntries.push({ path: fullPath, title: row.title, category: row.category || '' });
      }
    }
  } catch (error) {
    console.warn('SEO blog: could not load published DB slugs for internal links:', error.message);
  }

  return { allowed, blogEntries };
}

function suggestFallbackRoute(invalidPath, anchorLabel) {
  const text = normalizeVietnamese(`${invalidPath} ${anchorLabel}`);
  if (/toan/.test(text)) return '/on-thi-toan-csca';
  if (/vat ly|ly/.test(text)) return '/on-thi-vat-ly-csca';
  if (/hoa/.test(text)) return '/on-thi-hoa-csca';
  if (/tieng trung|han ngu/.test(text)) return '/on-thi-tieng-trung-csca';
  if (/tu vung/.test(text)) return '/tu-vung-csca';
  if (/cong thuc/.test(text)) return '/cong-thuc';
  if (/tai lieu|sach/.test(text)) return '/tailieu';
  if (/de thi thu|mo phong/.test(text)) return '/de-thi-thu-csca';
  if (/de thi|giai de/.test(text)) return '/de-thi-csca';
  if (/cau truc/.test(text)) return '/cau-truc-de';
  if (/lo trinh/.test(text)) return '/lo-trinh-on-thi-csca';
  if (/hoc bong|csc/.test(text)) return '/hoc-bong-du-hoc-trung-quoc';
  if (/du hoc|visa|ho so/.test(text)) return '/du-hoc-trung-quoc';
  if (/blog|bai viet/.test(text)) return '/blog';
  return null;
}

function sanitizeInternalLinks(content, allowedPaths) {
  if (!content || !allowedPaths) return { content: String(content || ''), repaired: [], removed: [] };
  const repaired = [];
  const removed = [];
  const next = String(content).replace(
    /\[([^\]]+)\]\((\/[^)\s]*)\)/g,
    (fullMatch, label, rawHref) => {
      const cleanPath = rawHref.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
      if (allowedPaths.has(cleanPath)) return fullMatch;
      const fallback = suggestFallbackRoute(cleanPath, label);
      if (fallback && allowedPaths.has(fallback)) {
        repaired.push({ from: rawHref, to: fallback, label });
        return `[${label}](${fallback})`;
      }
      removed.push({ from: rawHref, label });
      return label;
    },
  );
  return { content: next, repaired, removed };
}

function pickRelatedBlogLinks(keyword, category, blogEntries, limit = 6) {
  return [...blogEntries]
    .map((entry) => ({
      ...entry,
      score: Math.max(
        keywordSimilarity(keyword, entry.title),
        keywordSimilarity(`${keyword} ${category}`, `${entry.title} ${entry.category}`),
      ),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

const FALLBACK_IDEAS = [
  // Luyện thi CSCA & Tổng quan kỳ thi
  ['Luyện thi CSCA', 'lộ trình ôn thi CSCA từ số 0 trong 90 ngày', 'informational', ['kế hoạch ôn thi CSCA', 'tự học CSCA tại nhà', 'lịch ôn tập CSCA']],
  ['Luyện thi CSCA', 'quy chế phòng thi CSCA trên máy tính mới nhất', 'informational', ['luật thi CSCA', 'kinh nghiệm thi CSCA trên máy', 'lưu ý ngày thi CSCA']],
  ['Luyện thi CSCA', 'cách đăng ký dự thi CSCA và lệ phí thi chi tiết', 'transactional', ['hướng dẫn đăng ký thi CSCA', 'lệ phí thi CSCA bao nhiêu', 'lịch mở cổng đăng ký CSCA']],
  ['Luyện thi CSCA', 'thang điểm CSCA bao nhiêu điểm là đậu đại học top Trung Quốc', 'informational', ['điểm chuẩn CSCA các trường 985', 'cách tính điểm CSCA', 'mục tiêu điểm CSCA']],
  ['Đề thi & chiến thuật', 'cách phân bổ thời gian làm bài CSCA đạt điểm tối đa', 'informational', ['chiến thuật thi CSCA', 'quản lý thời gian thi CSCA', 'mẹo khoanh trắc nghiệm CSCA']],
  ['Đề thi & chiến thuật', 'phân tích các dạng câu hỏi bẫy thường gặp trong đề thi CSCA', 'informational', ['lỗi sai khi làm bài CSCA', 'kinh nghiệm tránh mất điểm CSCA']],
  ['Đề thi & chiến thuật', 'so sánh độ khó đề thi CSCA với đề thi tốt nghiệp THPT Việt Nam', 'commercial', ['CSCA có khó không', 'kiến thức CSCA khác gì THPT', 'ôn CSCA mất bao lâu']],

  // Môn Toán CSCA
  ['Toán CSCA', 'tổng hợp từ vựng toán tiếng Trung bắt buộc thuộc khi thi CSCA', 'informational', ['thuật ngữ toán CSCA', 'đọc đề toán tiếng Trung', 'bảng từ vựng toán học tiếng Trung']],
  ['Toán CSCA', 'chuyên đề hàm số và đạo hàm trọng tâm trong đề Toán CSCA', 'informational', ['ôn tập giải tích CSCA', 'dạng bài hàm số CSCA', 'công thức đạo hàm CSCA']],
  ['Toán CSCA', 'cách giải nhanh xác suất thống kê và tổ hợp trong đề Toán CSCA', 'informational', ['bài tập xác suất CSCA', 'mẹo giải nhanh toán CSCA', 'tổ hợp chỉnh hợp tiếng Trung']],
  ['Toán CSCA', 'hình học không gian và tọa độ Oxyz trong kỳ thi Toán CSCA', 'informational', ['hình học tọa độ CSCA', 'công thức hình học không gian CSCA']],

  // Môn Vật lý CSCA
  ['Vật lý CSCA', 'tổng hợp công thức Vật lý CSCA trọng tâm dễ ăn điểm nhất', 'informational', ['ôn vật lý CSCA', 'dạng bài vật lý CSCA', 'bảng công thức lý CSCA']],
  ['Vật lý CSCA', 'từ vựng Vật lý tiếng Trung chuyên ngành cho thí sinh thi CSCA', 'informational', ['thuật ngữ vật lý tiếng Trung', 'đọc hiểu đề lý CSCA']],
  ['Vật lý CSCA', 'chuyên đề cơ học và bảo toàn năng lượng trong đề Vật lý CSCA', 'informational', ['bài tập cơ học CSCA', 'định luật Newton CSCA', 'động lượng năng lượng CSCA']],
  ['Vật lý CSCA', 'chuyên đề điện trường và từ trường thường xuất hiện ở Vật lý CSCA', 'informational', ['ôn điện từ học CSCA', 'mạch điện CSCA', 'công thức điện từ CSCA']],

  // Môn Hóa học CSCA
  ['Hóa học CSCA', 'chủ đề Hóa học trọng tâm và cấu trúc đề Hóa CSCA', 'informational', ['ôn hóa CSCA', 'dạng bài hóa học CSCA', 'hóa đại cương CSCA']],
  ['Hóa học CSCA', 'bảng từ vựng Hóa học tiếng Trung và tên nguyên tố hay gặp ở CSCA', 'informational', ['tên nguyên tố hóa học tiếng Trung', 'thuật ngữ hóa CSCA', 'đọc đề hóa tiếng Trung']],
  ['Hóa học CSCA', 'cách làm nhanh bài toán cân bằng hóa học và dung dịch điện li CSCA', 'informational', ['bài tập pH CSCA', 'cân bằng phản ứng CSCA', 'hóa vô cơ CSCA']],
  ['Hóa học CSCA', 'tổng hợp phản ứng Hóa hữu cơ cốt lõi trong đề thi Hóa CSCA', 'informational', ['ôn hóa hữu cơ CSCA', 'hidrocacbon và dẫn xuất CSCA']],

  // Môn Tiếng Trung CSCA (Tự nhiên & Xã hội)
  ['Tiếng Trung CSCA', 'phân biệt Tiếng Trung Tự nhiên và Tiếng Trung Xã hội trong kỳ thi CSCA', 'commercial', ['chọn môn tiếng Trung CSCA', 'tiếng Trung học thuật CSCA', 'đề tiếng Trung tự nhiên xã hội']],
  ['Tiếng Trung CSCA', 'chiến thuật làm bài đọc hiểu văn bản học thuật Tiếng Trung CSCA', 'informational', ['mẹo đọc hiểu tiếng Trung CSCA', 'tăng tốc độ đọc tiếng Trung học thuật']],
  ['Tiếng Trung CSCA', 'cách xây dựng sổ tay từ vựng tiếng Trung chuyên ngành cho CSCA', 'informational', ['học từ vựng CSCA hiệu quả', 'flashcard từ vựng CSCA']],

  // Học bổng CSC & Các loại học bổng Trung Quốc
  ['Học bổng CSC', 'điều kiện xin học bổng CSC toàn phần hệ Đại học và Sau đại học mới nhất', 'informational', ['tiêu chuẩn học bổng CSC', 'GPA xin học bổng CSC', 'hồ sơ học bổng CSC']],
  ['Học bổng CSC', 'hướng dẫn viết Study Plan kế hoạch học tập xin học bổng CSC thuyết phục', 'informational', ['mẫu Study Plan du học Trung Quốc', 'cách viết kế hoạch học tập CSC']],
  ['Học bổng CSC', 'cách viết email xin thư chấp nhận giáo sư Pre-admission Letter Trung Quốc', 'informational', ['mẫu email gửi giáo sư Trung Quốc', 'xin thư giới thiệu giáo sư CSC']],
  ['Học bổng trường', 'so sánh học bổng CSC học bổng CIS Khổng Tử và học bổng Chính quyền tỉnh', 'commercial', ['các loại học bổng Trung Quốc', 'nên xin học bổng nào ở Trung Quốc', 'học bổng CIS là gì']],
  ['Học bổng trường', 'top học bổng Chính quyền tỉnh dễ trúng tuyển cho học sinh Việt Nam', 'commercial', ['học bổng tỉnh Bắc Kinh Thượng Hải', 'học bổng tỉnh Chiết Giang Giang Tô']],

  // Hồ sơ, Visa & Thủ tục du học
  ['Hồ sơ du học', 'checklist hồ sơ apply du học Trung Quốc từ A đến Z không thiếu giấy tờ', 'informational', ['giấy tờ du học Trung Quốc', 'dịch thuật công chứng hồ sơ du học', 'khám sức khỏe du học Trung Quốc']],
  ['Hồ sơ du học', 'hướng dẫn xin lý lịch tư pháp và khám sức khỏe du học Trung Quốc chuẩn mẫu', 'informational', ['mẫu giấy khám sức khỏe du học Trung Quốc', 'xin lý lịch tư pháp số 1 du học']],
  ['Visa & thủ tục', 'thủ tục xin visa X1 X2 du học Trung Quốc và kinh nghiệm nộp hồ sơ CVASC', 'informational', ['xin visa X1 Trung Quốc', 'giấy JW201 JW202 là gì', 'phỏng vấn visa du học Trung Quốc']],
  ['Visa & thủ tục', 'những việc cần làm trong 30 ngày đầu nhập cảnh Trung Quốc làm thẻ cư trú', 'informational', ['đổi visa X1 sang giấy phép cư trú', 'thủ tục nhập học đại học Trung Quốc']],

  // Chọn trường, chọn ngành & chi phí
  ['Chọn trường & ngành', 'giải thích nhóm trường 985 211 và Song Nhất Lưu khi chọn đại học Trung Quốc', 'commercial', ['xếp hạng đại học Trung Quốc', 'trường top Trung Quốc nhận điểm CSCA']],
  ['Chọn trường & ngành', 'top ngành học triển vọng cao tại Trung Quốc cho sinh viên Việt Nam', 'commercial', ['nên học ngành gì ở Trung Quốc', 'du học Trung Quốc ngành AI kinh tế thương mại']],
  ['Chi phí du học', 'chi phí du học Trung Quốc tự túc và bán phần một năm hết bao nhiêu tiền', 'commercial', ['sinh hoạt phí du học Trung Quốc', 'học phí đại học Trung Quốc theo thành phố']],

  // Đời sống, kinh nghiệm & công cụ học
  ['Đời sống du học sinh', 'hướng dẫn dùng Alipay WeChat Pay và các ứng dụng thiết yếu cho du học sinh Trung Quốc', 'informational', ['kinh nghiệm sống tại Trung Quốc', 'app cần tải khi đi du học Trung Quốc']],
  ['Kinh nghiệm apply', 'timeline apply học bổng và thi CSCA theo từng tháng tránh trễ hạn', 'informational', ['lịch apply học bổng Trung Quốc', 'thời điểm vàng thi CSCA và nộp CSC']],
  ['Công cụ & tài liệu học', 'top tài liệu sách và website luyện đề thi thử CSCA chất lượng cao', 'commercial', ['sách ôn thi CSCA', 'web luyện đề CSCA online', 'tài liệu CSCA miễn phí']],
];

function fallbackIdeas(existingKeys, focus) {
  const needle = normalizeVietnamese(focus || '');
  const filtered = FALLBACK_IDEAS
    .map(([category, primary_keyword, search_intent, secondary_keywords]) => ({
      topic: category,
      category,
      primary_keyword,
      secondary_keywords,
      search_intent,
      angle: `Hướng dẫn thực chiến, đầy đủ bước làm và lưu ý dành cho học sinh Việt Nam${focus ? `, nhấn mạnh góc nhìn ${focus}` : ''}`,
    }))
    .filter((idea) => !existingKeys.some((used) => keywordSimilarity(idea.primary_keyword, used) >= 0.62));

  if (needle) {
    filtered.sort((a, b) => {
      const aMatch = normalizeVietnamese(`${a.category} ${a.primary_keyword}`).includes(needle) ? 1 : 0;
      const bMatch = normalizeVietnamese(`${b.category} ${b.primary_keyword}`).includes(needle) ? 1 : 0;
      return bMatch - aMatch || (Math.random() - 0.5);
    });
  } else {
    filtered.sort(() => Math.random() - 0.5);
  }

  return filtered.slice(0, 12);
}

async function persistIdeas(ideas, focus, userId) {
  const saved = [];
  for (const idea of ideas) {
    const values = [
      idea.topic || idea.category || '',
      idea.category || 'Kiến thức CSCA',
      String(idea.primary_keyword || '').trim(),
      Array.isArray(idea.secondary_keywords) ? idea.secondary_keywords : [],
      idea.search_intent || 'informational',
      idea.angle || '',
      focus || '',
      userId || null,
    ];
    if (!values[2]) continue;
    const { rows } = await db.query(
      `INSERT INTO seo_blog_ideas (
         topic, category, primary_keyword, secondary_keywords,
         search_intent, angle, focus, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (primary_keyword) DO UPDATE SET
         topic=EXCLUDED.topic,
         category=EXCLUDED.category,
         secondary_keywords=EXCLUDED.secondary_keywords,
         search_intent=EXCLUDED.search_intent,
         angle=EXCLUDED.angle
       RETURNING *`,
      values,
    );
    saved.push(rows[0]);
  }
  return saved;
}

function validateSeo(post, allowedPaths = null) {
  const checks = [];
  const add = (key, ok, weight, message) => checks.push({ key, ok, weight, message });
  const keyword = String(post.primary_keyword || '').trim();
  const keywordLower = keyword.toLowerCase();
  const title = String(post.meta_title || post.title || '').trim();
  const metaDesc = String(post.meta_description || '').trim();
  const content = String(post.content || '');
  const wordCount = words(content);
  const faqCount = extractFaqCount(content);
  const internalLinks = extractInternalLinks(content);
  const invalidLinks = allowedPaths
    ? internalLinks.filter((item) => !allowedPaths.has(item.path)).map((item) => item.path)
    : [];
  const validLinkCount = internalLinks.length - invalidLinks.length;

  add('title_length', title.length >= 40 && title.length <= 65, 15, `SEO title nên dài 40-65 ký tự (hiện ${title.length})`);
  add('keyword_in_title', Boolean(keywordLower) && normalizeVietnamese(title).includes(normalizeVietnamese(keywordLower)), 15, 'SEO title cần chứa từ khóa chính');
  add('meta_length', metaDesc.length >= 120 && metaDesc.length <= 160, 15, `Meta description nên dài 120-160 ký tự (hiện ${metaDesc.length})`);
  add('keyword_in_slug', Boolean(keyword) && slugify(post.slug).includes(slugify(keyword)), 10, 'Slug cần chứa từ khóa chính');
  add('content_length', wordCount >= 1000, 15, `Nội dung nên có ít nhất 1000 từ (hiện ${wordCount} từ)`);
  add('headings', /^##\s/m.test(content) && /^###\s/m.test(content), 10, 'Bài cần có cấu trúc heading H2 và H3 rõ ràng');
  add('cover_alt', Boolean(post.cover_image && post.cover_image_alt), 10, 'Bài cần ảnh đại diện và alt text');
  add('faq', faqCount >= 2, 5, `Nên có mục Câu hỏi thường gặp dạng H3 (hiện ${faqCount} câu)`);
  add('internal_link', validLinkCount >= 2 && invalidLinks.length === 0, 5, invalidLinks.length ? `Có ${invalidLinks.length} liên kết nội bộ không hợp lệ` : `Nên có ít nhất 2 liên kết nội bộ hợp lệ (hiện ${validLinkCount})`);

  return {
    score: checks.reduce((n, c) => n + (c.ok ? c.weight : 0), 0),
    checks,
    metrics: {
      word_count: wordCount,
      read_time: calculateReadTime(content),
      faq_count: faqCount,
      internal_link_count: validLinkCount,
      invalid_internal_links: invalidLinks,
    },
  };
}

async function cannibalization(primaryKeyword, excludeId) {
  const target = String(primaryKeyword || '').trim();
  if (!target) return { conflict: false, exactConflict: false, posts: [] };

  const { rows } = await db.query(
    `SELECT id, title, slug, status, primary_keyword
     FROM seo_blog_posts
     WHERE status <> 'archived'
       AND ($1::bigint IS NULL OR id <> $1)
     ORDER BY created_at DESC
     LIMIT 300`,
    [excludeId || null],
  );

  const matches = [];
  for (const row of rows) {
    const sim = Math.max(
      keywordSimilarity(target, row.primary_keyword),
      keywordSimilarity(target, row.title),
    );
    if (sim >= 0.62) {
      matches.push({
        id: row.id,
        title: row.title,
        slug: row.slug,
        status: row.status,
        primary_keyword: row.primary_keyword,
        similarity: sim,
        source: 'db',
      });
    }
  }

  for (const staticPost of loadStaticBlogCatalog()) {
    const sim = Math.max(
      keywordSimilarity(target, staticPost.title),
      keywordSimilarity(target, staticPost.slug.replace(/-/g, ' ')),
    );
    if (sim >= 0.68) {
      matches.push({
        id: `static:${staticPost.slug}`,
        title: staticPost.title,
        slug: staticPost.slug,
        status: 'published',
        primary_keyword: staticPost.title,
        similarity: sim,
        source: 'static',
      });
    }
  }

  matches.sort((a, b) => b.similarity - a.similarity);
  const exactConflict = matches.some((item) => item.similarity >= 0.95);
  return {
    conflict: matches.length > 0,
    exactConflict,
    posts: matches.slice(0, 8),
  };
}

function evaluateQualityGate(post, { allowedPaths, cannibalizationResult, minScore = 85, minWords = 1000 } = {}) {
  const seo = validateSeo(post, allowedPaths);
  const reasons = [];

  if (seo.score < minScore) reasons.push(`Điểm SEO ${seo.score}/100 < ngưỡng ${minScore}`);
  if (seo.metrics.word_count < minWords) reasons.push(`Độ dài ${seo.metrics.word_count} từ < ngưỡng ${minWords} từ`);
  if (!post.cover_image) reasons.push('Thiếu ảnh đại diện (cover_image)');
  if (seo.metrics.faq_count < 2) reasons.push(`Thiếu mục FAQ chuẩn H2/H3 (hiện ${seo.metrics.faq_count} câu)`);
  if (seo.metrics.invalid_internal_links.length > 0) {
    reasons.push(`Có link nội bộ ngoài whitelist: ${seo.metrics.invalid_internal_links.join(', ')}`);
  }
  if (seo.metrics.internal_link_count < 2) {
    reasons.push(`Cần tối thiểu 2 internal links hợp lệ (hiện ${seo.metrics.internal_link_count})`);
  }
  if (cannibalizationResult?.exactConflict) {
    reasons.push(`Trùng từ khóa trực tiếp với bài đã có: ${cannibalizationResult.posts[0]?.title}`);
  }

  return {
    passed: reasons.length === 0,
    score: seo.score,
    wordCount: seo.metrics.word_count,
    readTime: seo.metrics.read_time,
    faqCount: seo.metrics.faq_count,
    validInternalLinks: seo.metrics.internal_link_count,
    invalidInternalLinks: seo.metrics.invalid_internal_links,
    hasCoverImage: Boolean(post.cover_image),
    reasons,
    seo,
  };
}

function imageSearchTerms(query, topic) {
  const text = normalizeVietnamese(`${query || ''} ${topic || ''}`);
  const terms = [];
  if (/visa|phong van|thu tuc|x1|x2|nhap canh|cu tru/.test(text)) {
    terms.push('China student visa passport application documents', 'passport travel documents desk');
  }
  if (/hoc bong|csc|cis|khong tu|scholarship|study plan/.test(text)) {
    terms.push('international student scholarship university China', 'Chinese university campus students');
  }
  if (/ho so|apply|admission|jw201|jw202|ly lich|kham suc khoe/.test(text)) {
    terms.push('university application admission documents desk', 'student filling application documents');
  }
  if (/toan|math|giai tich|hinh hoc|xac suat/.test(text)) {
    terms.push('student studying mathematics notebook desk', 'mathematics formulas notebook study');
  }
  if (/vat ly|physics|co hoc|dien tu/.test(text)) {
    terms.push('physics laboratory student study science', 'science student studying desk notebook');
  }
  if (/hoa hoc|chemistry|nguyen to|huu co|vo co/.test(text)) {
    terms.push('chemistry laboratory science glass student', 'student studying science books desk');
  }
  if (/csca|on thi|de thi|tieng trung|tu vung|hsk/.test(text)) {
    terms.push('Asian students studying exam classroom', 'Chinese language study books desk');
  }
  if (/chon truong|dai hoc|nganh hoc|985|211/.test(text)) {
    terms.push('Chinese university campus library students', 'university campus China architecture');
  }
  if (/chi phi|hoc phi|sinh hoat phi/.test(text)) {
    terms.push('student budgeting calculator notebook', 'education cost planning desk');
  }
  if (/doi song|du hoc sinh|ky tuc xa|alipay|wechat/.test(text)) {
    terms.push('international students university campus China', 'Asian students dormitory study');
  }
  if (/du hoc|trung quoc|china/.test(text)) {
    terms.push('international students studying at Chinese university', 'China university campus students library');
  }
  if (/tai lieu|cong cu|sach|lo trinh/.test(text)) {
    terms.push('study books notes laptop desk', 'exam preparation study materials');
  }
  terms.push('Asian university student studying laptop books');
  return [...new Set(terms)];
}

async function findImages(query, topic, limit = 8, page = 1) {
  const results = [];
  const searches = imageSearchTerms(query, topic);
  for (const search of searches) {
    if (process.env.PEXELS_API_KEY) {
      try {
        const { data } = await axios.get('https://api.pexels.com/v1/search', {
          headers: { Authorization: process.env.PEXELS_API_KEY },
          params: { query: search, per_page: Math.min(limit, 8), page, orientation: 'landscape' },
          timeout: 10000,
        });
        for (const p of data.photos || []) {
          results.push({
            url: p.src.large2x || p.src.large,
            thumbnail: p.src.medium,
            alt: p.alt || query,
            source: 'Pexels',
            source_url: p.url,
            search_query: search,
          });
        }
      } catch (error) {
        console.warn('SEO image Pexels search failed, trying next source:', error.response?.status || error.message);
      }
    }
    if (process.env.UNSPLASH_ACCESS_KEY) {
      try {
        const { data } = await axios.get('https://api.unsplash.com/search/photos', {
          headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` },
          params: { query: search, per_page: Math.min(limit, 8), page, orientation: 'landscape' },
          timeout: 10000,
        });
        for (const p of data.results || []) {
          results.push({
            url: p.urls.regular,
            thumbnail: p.urls.small,
            alt: p.alt_description || query,
            source: `Unsplash / ${p.user?.name || ''}`.trim(),
            source_url: p.links.html,
            search_query: search,
          });
        }
      } catch (error) {
        console.warn('SEO image Unsplash search failed, trying next query:', error.response?.status || error.message);
      }
    }
    if (results.length >= limit) break;
  }
  const curated = topicImageLibrary()[slugify(topic)];
  if (!results.length && curated) results.push(curated);
  return [...new Map(results.map((image) => [image.url, image])).values()].slice(0, limit);
}

async function findImage(query, topic) {
  const candidates = await findImages(query, topic, 6, 1);
  if (!candidates.length) return null;
  // Prefer an image URL not already used by recent posts so blog cards stay visually diverse
  try {
    const { rows } = await db.query(
      `SELECT cover_image FROM seo_blog_posts WHERE cover_image IS NOT NULL ORDER BY created_at DESC LIMIT 60`,
    );
    const usedUrls = new Set(rows.map((r) => r.cover_image));
    const fresh = candidates.find((img) => !usedUrls.has(img.url));
    if (fresh) return fresh;
  } catch {}
  return candidates[0];
}

function buildArticlePrompt({ input, keyword, relatedBlogLinks }) {
  const coreRoutesBlock = STATIC_INTERNAL_ROUTES
    .map((item) => `- ${item.path} (${item.label})`)
    .join('\n');
  const relatedBlogBlock = relatedBlogLinks.length
    ? relatedBlogLinks.map((item) => `- ${item.path} (${item.title})`).join('\n')
    : '- /blog (Blog ôn thi CSCA & du học Trung Quốc)';

  return `Bạn là chuyên gia biên tập nội dung SEO cấp cao cho Moly CSCA (molycsca.com) — nền tảng ôn thi CSCA mô phỏng và cẩm nang săn học bổng, du học Trung Quốc dành cho học sinh, sinh viên Việt Nam.

Hãy viết một bài blog SEO tiếng Việt THẬT ĐẦY ĐỦ, CHI TIẾT, CHUYÊN SÂU và DỄ ÁP DỤNG cho từ khóa chính: "${keyword}".

Thông tin định hướng:
- Chuyên mục (category): ${input.category || 'AI tự chọn phù hợp nhất'}
- Chủ đề (topic): ${input.topic || input.category || 'AI tự chọn'}
- Ý định tìm kiếm (search_intent): ${input.search_intent || 'informational'}
- Góc triển khai (angle): ${input.angle || 'Hướng dẫn thực chiến, cụ thể từng bước cho học sinh Việt Nam'}
- Từ khóa phụ gợi ý: ${JSON.stringify(input.secondary_keywords || [])}

YÊU CẦU CHẤT LƯỢNG BẮT BUỘC:
1. Độ dài nội dung (content): từ 1.300 đến 2.000 từ, đi sâu vào thực tế (có ví dụ minh họa, checklist, bảng so sánh Markdown dạng | Cột 1 | Cột 2 |, hoặc kế hoạch theo tuần/tháng khi phù hợp). Không viết chung chung sáo rỗng.
2. Cấu trúc Markdown rõ ràng:
   - Mở bài ngắn gọn đi thẳng vào vấn đề, chứa từ khóa chính tự nhiên trong 100 từ đầu.
   - Có 4-6 mục H2 (##) và các tiểu mục H3 (###) phân tầng hợp lý.
   - Cuối bài BẮT BUỘC có mục "## Câu hỏi thường gặp" gồm đúng 4-5 câu hỏi dạng "### Câu hỏi?" và ngay dưới là đoạn trả lời súc tích 2-4 câu (để hệ thống trích xuất Schema FAQPage).
3. Tính chính xác & trung thực:
   - KHÔNG bịa đặt số liệu thống kê, mốc ngày thi chính xác, mức lệ phí hoặc tỷ lệ đậu chưa được xác thực. Khi đề cập lịch thi, lệ phí hoặc chính sách có thể thay đổi theo từng năm, hãy ghi chú rõ thí sinh cần đối chiếu thông báo mới nhất từ hội đồng thi CSCA / trường mục tiêu.
4. Liên kết nội bộ (Internal Links) — CỰC KỲ QUAN TRỌNG:
   - Chèn tự nhiên 3 đến 5 liên kết nội bộ dạng [từ khóa neo tự nhiên](/duong-dan) trong bài viết.
   - TUYỆT ĐỐI CHỈ ĐƯỢC SỬ DỤNG đường dẫn có trong DANH SÁCH WHITELIST dưới đây, KHÔNG TỰ BỊA URL KHÁC:
[Các trang chức năng & landing page thật trên molycsca.com]
${coreRoutesBlock}

[Các bài blog liên quan thật trên molycsca.com]
${relatedBlogBlock}

5. Định dạng & Metadata chuẩn SEO:
   - Không dùng cú pháp in đậm Markdown (tuyệt đối không xuất dấu ** trong nội dung).
   - "meta_title": dài từ 45 đến 62 ký tự, BẮT BUỘC chứa chính xác từ khóa chính (hoặc cụm cốt lõi của từ khóa chính).
   - "meta_description": dài từ 125 đến 155 ký tự, chứa từ khóa chính và lời kêu gọi hành động tự nhiên.
   - "slug": tiếng Việt không dấu nối bằng dấu gạch ngang, chứa từ khóa chính, ngắn gọn.
   - "excerpt": 110 đến 200 ký tự, tóm tắt hấp dẫn cho thẻ bài viết.
   - "cover_image_alt": mô tả ảnh tự nhiên bằng tiếng Việt, chứa từ khóa chính.
   - "tags": mảng 4-6 thẻ ngắn gọn liên quan.

Trả về DUY NHẤT một JSON object hợp lệ (không markdown fence, không giải thích ngoài JSON) với đúng các trường:
title, meta_title, slug, excerpt, meta_description, content, secondary_keywords, search_intent, topic, category, tags, cover_image_alt.`;
}

function buildPolishPrompt({ draft, keyword, quality, allowedListText }) {
  return `Bạn là biên tập viên SEO trưởng của Moly CSCA. Bài nháp JSON dưới đây chưa đạt Quality Gate.
Hãy CHỈNH SỬA và NÂNG CẤP bài viết để khắc phục TRIỆT ĐỂ mọi vấn đề sau:
${quality.reasons.map((r, i) => `${i + 1}. ${r}`).join('\n')}

Quy tắc bắt buộc khi sửa:
- Giữ nguyên từ khóa chính: "${keyword}".
- Đảm bảo meta_title dài 45-62 ký tự và chứa từ khóa chính.
- Đảm bảo meta_description dài 125-155 ký tự và chứa từ khóa chính.
- Đảm bảo slug chứa từ khóa chính (không dấu, nối bằng dấu gạch ngang).
- Đảm bảo nội dung >= 1200 từ, sâu sắc, có H2 (##), H3 (###), và mục "## Câu hỏi thường gặp" gồm ít nhất 4 câu dạng "### Câu hỏi?".
- Chỉ dùng 3-5 internal links nằm trong danh sách hợp lệ:
${allowedListText}
- Tuyệt đối không dùng dấu ** trong content.
- Trả về DUY NHẤT một JSON object hợp lệ gồm đủ các trường: title, meta_title, slug, excerpt, meta_description, content, secondary_keywords, search_intent, topic, category, tags, cover_image_alt.

BÀI NHÁP HIỆN TẠI:
${JSON.stringify(draft).slice(0, 32000)}`;
}

async function generate(input, userId, options = {}) {
  const keyword = String(input.primary_keyword || '').trim();
  if (!keyword) throw Object.assign(new Error('primary_keyword is required'), { status: 400 });

  const dryRun = Boolean(options.dryRun);
  const polishIfNeeded = options.polishIfNeeded !== false;
  const minScore = Number(options.minScore || 85);
  const minWords = Number(options.minWords || 1000);

  if (!dryRun) {
    const existingPost = await db.query(
      `SELECT * FROM seo_blog_posts WHERE lower(trim(primary_keyword))=lower(trim($1)) ORDER BY created_at DESC LIMIT 1`,
      [keyword],
    );
    if (existingPost.rows[0]) {
      await db.query(
        `UPDATE seo_blog_ideas SET status='used',used_post_id=$1,used_at=COALESCE(used_at,NOW()) WHERE lower(trim(primary_keyword))=lower(trim($2))`,
        [existingPost.rows[0].id, keyword],
      );
      return { ...existingPost.rows[0], reused_existing: true };
    }
  }

  const { allowed: allowedPaths, blogEntries } = await getAllowedInternalPaths();
  const relatedBlogLinks = pickRelatedBlogLinks(keyword, input.category || '', blogEntries, 6);
  const prompt = buildArticlePrompt({ input, keyword, relatedBlogLinks });

  const models = getSeoBlogModels(options.model);
  const primaryModel = models[0];
  const maxTokens = Number(process.env.SEO_BLOG_AI_MAX_TOKENS || 10000);

  const callJson = async (promptText, feature, temperature) => {
    const raw = await callAdminExamAI(promptText, {
      model: primaryModel,
      models,
      maxTokens,
      temperature,
      feature,
      responseFormat: { type: 'json_object' },
    });
    return raw;
  };

  let parsed;
  let raw;
  try {
    raw = await callJson(prompt, 'seo_blog', 0.35);
    parsed = parseGeneratedJson(raw);
  } catch {
    const retryPrompt = `${prompt}\nLẦN TRƯỚC SAI ĐỊNH DẠNG. Chỉ xuất đúng một JSON object hợp lệ, không markdown fence, không giải thích, không trailing comma.`;
    raw = await callJson(retryPrompt, 'seo_blog_retry', 0.15);
    try {
      parsed = parseGeneratedJson(raw);
    } catch {
      const repairPrompt = `Repair this malformed or truncated JSON. Preserve all Vietnamese article content. Return exactly one valid JSON object with fields title,meta_title,slug,excerpt,meta_description,content,secondary_keywords,search_intent,topic,category,tags,cover_image_alt. No markdown fence or explanation.\n\n${String(raw).slice(0, 32000)}`;
      const repaired = await callJson(repairPrompt, 'seo_blog_json_repair', 0);
      parsed = parseGeneratedJson(repaired);
    }
  }

  const normalizeDraft = (candidate, image) => {
    const cleanContent = String(candidate.content || '').replace(/\*\*/g, '');
    const sanitized = sanitizeInternalLinks(cleanContent, allowedPaths);
    const metaTitle = String(candidate.meta_title || candidate.title || '').trim();
    const metaDescription = String(candidate.meta_description || candidate.excerpt || '').trim();
    const finalSlug = slugify(candidate.slug || candidate.title || keyword);
    return {
      draft: {
        ...candidate,
        primary_keyword: keyword,
        title: String(candidate.title || metaTitle || keyword).trim(),
        meta_title: metaTitle,
        meta_description: metaDescription,
        excerpt: String(candidate.excerpt || metaDescription).trim(),
        slug: finalSlug,
        content: sanitized.content,
        read_time: calculateReadTime(sanitized.content),
        secondary_keywords: Array.isArray(candidate.secondary_keywords)
          ? candidate.secondary_keywords.filter(Boolean)
          : (Array.isArray(input.secondary_keywords) ? input.secondary_keywords : []),
        tags: Array.isArray(candidate.tags) ? candidate.tags.filter(Boolean) : [],
        category: String(candidate.category || input.category || 'Luyện thi CSCA').trim(),
        topic: String(candidate.topic || input.topic || candidate.category || input.category || 'Luyện thi CSCA').trim(),
        search_intent: String(candidate.search_intent || input.search_intent || 'informational').trim(),
        cover_image: image?.url || candidate.cover_image || null,
        cover_image_alt: candidate.cover_image_alt || image?.alt || `${keyword} - Moly CSCA`,
        cover_image_source: image?.source || candidate.cover_image_source || null,
        cover_image_source_url: image?.source_url || candidate.cover_image_source_url || null,
      },
      linkAudit: { repaired: sanitized.repaired, removed: sanitized.removed },
    };
  };

  const image = await findImage(keyword, parsed.topic || input.topic || input.category).catch(() => null);
  let { draft, linkAudit } = normalizeDraft(parsed, image);
  const cannibalizationResult = await cannibalization(keyword, null);
  let quality = evaluateQualityGate(draft, { allowedPaths, cannibalizationResult, minScore, minWords });
  let polished = false;

  if (polishIfNeeded && !quality.passed) {
    const fixableReasons = quality.reasons.filter(
      (reason) => !reason.startsWith('Thiếu ảnh đại diện') && !reason.startsWith('Trùng từ khóa trực tiếp'),
    );
    if (fixableReasons.length > 0) {
      try {
        const allowedListText = [
          ...STATIC_INTERNAL_ROUTES.map((item) => item.path),
          ...relatedBlogLinks.map((item) => item.path),
        ].join(', ');
        const polishPrompt = buildPolishPrompt({
          draft,
          keyword,
          quality: { ...quality, reasons: fixableReasons },
          allowedListText,
        });
        const polishedRaw = await callJson(polishPrompt, 'seo_blog_polish', 0.2);
        const polishedParsed = parseGeneratedJson(polishedRaw);
        const next = normalizeDraft(polishedParsed, image);
        const nextQuality = evaluateQualityGate(next.draft, { allowedPaths, cannibalizationResult, minScore, minWords });
        if (nextQuality.score >= quality.score && nextQuality.wordCount >= Math.min(minWords, quality.wordCount)) {
          draft = next.draft;
          linkAudit = next.linkAudit;
          quality = nextQuality;
          polished = true;
        }
      } catch (polishError) {
        console.warn('SEO blog polish pass failed, keeping initial draft:', polishError.message);
      }
    }
  }

  const generationMetadata = {
    image_search_query: keyword,
    image_found: Boolean(image),
    image_source: image?.source || null,
    models_chain: models,
    polished,
    word_count: quality.wordCount,
    faq_count: quality.faqCount,
    quality_gate_passed: quality.passed,
    quality_gate_reasons: quality.reasons,
    links_repaired: linkAudit.repaired,
    links_removed: linkAudit.removed,
    source: options.source || 'admin_manual',
  };

  const payload = {
    ...draft,
    status: options.status || 'draft',
    scheduled_at: options.scheduled_at || null,
    published_at: options.published_at || null,
    generated_provider: aiConfig.adminExam?.provider || '9router',
    generated_model: primaryModel,
    generation_prompt: { prompt },
    generation_metadata: generationMetadata,
    created_by: userId || null,
  };

  if (dryRun) {
    return {
      ...payload,
      id: null,
      dry_run: true,
      quality_gate: quality,
      cannibalization: cannibalizationResult,
    };
  }

  const created = await create(payload);
  return {
    ...created,
    quality_gate: quality,
    cannibalization: cannibalizationResult,
  };
}

async function collectExistingKeywordCorpus() {
  const { rows: postRows } = await db.query(
    `SELECT primary_keyword, title FROM seo_blog_posts
     WHERE status <> 'archived'
     ORDER BY created_at DESC LIMIT 250`,
  );
  const { rows: ideaRows } = await db.query(
    `SELECT primary_keyword FROM seo_blog_ideas
     WHERE status <> 'dismissed'
     ORDER BY created_at DESC LIMIT 250`,
  );
  const staticPosts = loadStaticBlogCatalog();

  const existing = [
    ...postRows.flatMap((row) => [row.primary_keyword, row.title]),
    ...ideaRows.map((row) => row.primary_keyword),
    ...staticPosts.map((item) => item.title),
  ]
    .map((item) => String(item || '').trim())
    .filter(Boolean);

  return [...new Set(existing)];
}

async function suggestIdeas(input = {}, userId) {
  const existing = await collectExistingKeywordCorpus();
  const focus = String(input.focus || '').trim();
  const prompt = `Bạn là chiến lược gia SEO nội dung hàng đầu cho Moly CSCA (molycsca.com) — nền tảng ôn thi CSCA mô phỏng và cẩm nang du học Trung Quốc cho học sinh Việt Nam.

Hãy đề xuất đúng 15 ý tưởng bài viết SEO thật đa dạng, chuyên sâu, có lưu lượng tìm kiếm tự nhiên tốt${focus ? `, ưu tiên định hướng "${focus}"` : ''}.

Phải trải đều qua nhiều trụ cột nội dung:
1. Kỳ thi CSCA tổng quan (cấu trúc, thang điểm, lịch thi, lệ phí, quy chế phòng thi máy tính, so sánh CSCA vs HSK/THPT).
2. Từng môn thi CSCA chuyên sâu: Toán CSCA (giải tích, xác suất, hình học, từ vựng toán tiếng Trung), Vật lý CSCA (cơ học, điện từ, công thức), Hóa học CSCA (hóa đại cương, hữu cơ, vô cơ, thuật ngữ hóa), Tiếng Trung CSCA (Tự nhiên vs Xã hội, đọc hiểu học thuật).
3. Học bổng du học Trung Quốc: học bổng CSC, học bổng CIS (Khổng Tử), học bổng Chính quyền tỉnh, học bổng trường, viết Study Plan, xin Pre-admission letter.
4. Hồ sơ, thủ tục & visa: checklist giấy tờ, JW201/JW202, khám sức khỏe, lý lịch tư pháp, visa X1/X2, thủ tục nhập cảnh & thẻ cư trú.
5. Chọn trường (985/211/Song Nhất Lưu), chọn ngành hot, chi phí học tập & sinh hoạt, đời sống du học sinh, kinh nghiệm & công cụ tự học.

KHÔNG ĐƯỢC lặp lại hoặc gần trùng ý định tìm kiếm với các chủ đề/từ khóa đã có sau:
${JSON.stringify(existing.slice(0, 180))}

Trả về DUY NHẤT JSON thuần:
{"ideas":[{"topic":"...","category":"...","primary_keyword":"...","secondary_keywords":["...","...","..."],"search_intent":"informational|commercial|transactional","angle":"góc triển khai thực chiến, cụ thể và khác biệt"}]}

Yêu cầu từ khóa: tiếng Việt tự nhiên, độ dài 4-10 từ (long-tail cụ thể), không chung chung, có thể triển khai thành bài viết chuyên sâu 1500+ từ.`;

  const models = getSeoBlogModels();
  const primaryModel = models[0];
  try {
    let raw = await callAdminExamAI(prompt, {
      model: primaryModel,
      models,
      maxTokens: 4000,
      temperature: 0.75,
      feature: 'seo_blog_ideas',
      responseFormat: { type: 'json_object' },
    });
    let parsed;
    try {
      parsed = parseGeneratedJson(raw);
    } catch {
      raw = await callAdminExamAI(
        `Convert the following output to valid JSON using exactly the schema {"ideas":[{"topic":"","category":"","primary_keyword":"","secondary_keywords":[],"search_intent":"informational","angle":""}]}. Return JSON only.\n\n${String(raw).slice(0, 14000)}`,
        { model: primaryModel, models, maxTokens: 4000, temperature: 0.1, feature: 'seo_blog_ideas_repair', responseFormat: { type: 'json_object' } },
      );
      parsed = parseGeneratedJson(raw);
    }
    const ideas = Array.isArray(parsed) ? parsed : Array.isArray(parsed.ideas) ? parsed.ideas : [];
    const seenBatch = [];
    const valid = ideas.filter((idea) => {
      const kw = String(idea?.primary_keyword || '').trim();
      if (!kw) return false;
      if (existing.some((used) => keywordSimilarity(kw, used) >= 0.65)) return false;
      if (seenBatch.some((used) => keywordSimilarity(kw, used) >= 0.65)) return false;
      seenBatch.push(kw);
      return true;
    });
    if (valid.length) return persistIdeas(valid.slice(0, 15), focus, userId);
  } catch (error) {
    console.warn('SEO idea AI output invalid, using curated fallback:', error.message);
  }
  return persistIdeas(fallbackIdeas(existing, focus), focus, userId);
}

async function listIdeas(status = 'unused') {
  await db.query(
    `WITH matched AS (
       SELECT DISTINCT ON (idea.id) idea.id AS idea_id, post.id AS post_id, post.created_at
       FROM seo_blog_ideas idea
       JOIN seo_blog_posts post ON lower(trim(post.primary_keyword))=lower(trim(idea.primary_keyword))
       WHERE idea.status='unused'
       ORDER BY idea.id, post.created_at DESC
     )
     UPDATE seo_blog_ideas idea SET
       status='used',
       used_post_id=matched.post_id,
       used_at=COALESCE(idea.used_at, matched.created_at, NOW())
     FROM matched
     WHERE idea.id=matched.idea_id`,
  );
  const args = [];
  let where = 'TRUE';
  if (status && status !== 'all') {
    args.push(status);
    where = `status=$${args.length}`;
  }
  const { rows } = await db.query(
    `SELECT * FROM seo_blog_ideas WHERE ${where}
     ORDER BY CASE status WHEN 'unused' THEN 0 WHEN 'used' THEN 1 ELSE 2 END, created_at DESC
     LIMIT 200`,
    args,
  );
  return rows;
}

async function updateIdea(id, data = {}) {
  const status = ['unused', 'used', 'dismissed'].includes(data.status) ? data.status : 'used';
  const { rows } = await db.query(
    `UPDATE seo_blog_ideas SET status=$1, used_post_id=$2,
       used_at=CASE WHEN $1='used' THEN NOW() ELSE NULL END
     WHERE id=$3 RETURNING *`,
    [status, data.used_post_id || null, id],
  );
  return rows[0] || null;
}

async function deleteIdea(id) {
  const result = await db.query('DELETE FROM seo_blog_ideas WHERE id=$1', [id]);
  return result.rowCount > 0;
}

async function create(data) {
  const nextData = { ...data };
  if (nextData.content !== undefined && (!nextData.read_time || Number(nextData.read_time) <= 1)) {
    nextData.read_time = calculateReadTime(nextData.content);
  }
  const baseSlug = slugify(nextData.slug || nextData.title);
  if (!baseSlug) throw Object.assign(new Error('slug/title is required'), { status: 400 });
  const cols = [...FIELDS.filter((k) => k !== 'slug'), 'generated_provider', 'generated_model', 'generation_prompt', 'generation_metadata', 'created_by']
    .filter((k) => nextData[k] !== undefined);
  const vals = cols.map((k) => (['generation_prompt', 'generation_metadata'].includes(k) ? JSON.stringify(nextData[k]) : nextData[k]));
  let post;
  for (let attempt = 1; attempt <= 20; attempt++) {
    const slug = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
    try {
      const { rows } = await db.query(
        `INSERT INTO seo_blog_posts (${cols.join(',')},slug,updated_at) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')},$${cols.length + 1},NOW()) RETURNING *`,
        [...vals, slug],
      );
      post = rows[0];
      break;
    } catch (error) {
      if (error.code !== '23505' || error.constraint !== 'seo_blog_posts_slug_key' || attempt === 20) throw error;
    }
  }
  if (post.primary_keyword) {
    await db.query(
      `UPDATE seo_blog_ideas SET status='used',used_post_id=$1,used_at=NOW() WHERE lower(trim(primary_keyword))=lower(trim($2))`,
      [post.id, post.primary_keyword],
    );
  }
  return post;
}

async function update(id, data) {
  const nextData = { ...data };
  if (nextData.content !== undefined && (nextData.read_time === undefined || Number(nextData.read_time) <= 1)) {
    nextData.read_time = calculateReadTime(nextData.content);
  }
  const cols = FIELDS.filter((k) => nextData[k] !== undefined && k !== 'slug');
  if (nextData.slug !== undefined) {
    nextData.slug = slugify(nextData.slug);
    cols.push('slug');
  }
  if (!cols.length) return get(id);
  const { rows } = await db.query(
    `UPDATE seo_blog_posts SET ${cols.map((k, i) => `${k}=$${i + 1}`).join(',')},updated_at=NOW() WHERE id=$${cols.length + 1} RETURNING *`,
    [...cols.map((k) => nextData[k]), id],
  );
  const post = rows[0];
  if (post?.primary_keyword) {
    await db.query(
      `UPDATE seo_blog_ideas SET status='used',used_post_id=$1,used_at=COALESCE(used_at,NOW()) WHERE lower(trim(primary_keyword))=lower(trim($2))`,
      [post.id, post.primary_keyword],
    );
  }
  return post;
}

async function get(id) {
  const { rows } = await db.query('SELECT * FROM seo_blog_posts WHERE id=$1', [id]);
  return rows[0];
}

module.exports = {
  STATIC_INTERNAL_ROUTES,
  FALLBACK_IDEAS,
  calculateReadTime,
  keywordSimilarity,
  loadStaticBlogCatalog,
  getSeoBlogModels,
  getAllowedInternalPaths,
  sanitizeInternalLinks,
  evaluateQualityGate,
  validateSeo,
  cannibalization,
  findImage,
  findImages,
  generate,
  suggestIdeas,
  listIdeas,
  updateIdea,
  deleteIdea,
  publishDuePosts,
  create,
  update,
  get,
};
