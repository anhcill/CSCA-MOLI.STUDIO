const test = require('node:test');
const assert = require('node:assert/strict');
const seoBlogService = require('../src/services/seoBlogService');

test('loadStaticBlogCatalog loads all 42 static blog posts', () => {
  const catalog = seoBlogService.loadStaticBlogCatalog(true);
  assert.ok(Array.isArray(catalog));
  assert.ok(catalog.length >= 42, `Expected >= 42 static posts, got ${catalog.length}`);
  assert.ok(catalog.some((item) => item.slug === 'chung-chi-csca-la-gi'));
});

test('calculateReadTime computes realistic reading time', () => {
  const shortText = 'hello '.repeat(50);
  const longText = 'từ '.repeat(1320);
  assert.equal(seoBlogService.calculateReadTime(shortText), 1);
  assert.equal(seoBlogService.calculateReadTime(longText), 6);
});

test('keywordSimilarity detects near-duplicate Vietnamese keywords', () => {
  const simSame = seoBlogService.keywordSimilarity('lộ trình ôn thi CSCA', 'Lộ Trình Ôn Thi CSCA');
  const simNear = seoBlogService.keywordSimilarity('cách ôn thi toán CSCA hiệu quả', 'ôn thi toán CSCA đạt điểm cao');
  const simBroadTag = seoBlogService.keywordSimilarity('kế hoạch 30 ngày ôn vật lý CSCA', 'CSCA');
  const simDiff = seoBlogService.keywordSimilarity('thủ tục xin visa X1 Trung Quốc', 'công thức vật lý CSCA');
  assert.equal(simSame, 1);
  assert.ok(simNear >= 0.5, `Expected near similarity >= 0.5, got ${simNear}`);
  assert.ok(simBroadTag < 0.35, `Broad single-word tag must not trigger duplicate, got ${simBroadTag}`);
  assert.ok(simDiff < 0.2, `Expected different similarity < 0.2, got ${simDiff}`);
});

test('sanitizeInternalLinks keeps whitelisted routes and repairs/removes hallucinated paths', () => {
  const allowed = new Set([
    '/on-thi-toan-csca',
    '/de-thi-thu-csca',
    '/blog/chung-chi-csca-la-gi',
  ]);
  const markdown = [
    'Xem [đề thi thử](/de-thi-thu-csca) và [CSCA là gì](/blog/chung-chi-csca-la-gi).',
    'Link bịa toán [luyện toán](/khoa-hoc-toan-csca-sieu-toc) và link lạ [khuyến mãi](/flash-sale-999).',
  ].join('\n');

  const result = seoBlogService.sanitizeInternalLinks(markdown, allowed);
  assert.ok(result.content.includes('[đề thi thử](/de-thi-thu-csca)'));
  assert.ok(result.content.includes('[CSCA là gì](/blog/chung-chi-csca-la-gi)'));
  assert.ok(result.content.includes('[luyện toán](/on-thi-toan-csca)'));
  assert.ok(!result.content.includes('/flash-sale-999'));
  assert.ok(result.content.includes('khuyến mãi'));
  assert.equal(result.repaired.length, 1);
  assert.equal(result.removed.length, 1);
});

test('evaluateQualityGate enforces SEO score, length, FAQ, cover image, and valid internal links', () => {
  const allowed = new Set(['/de-thi-thu-csca', '/on-thi-toan-csca']);
  const body = [
    'Mở bài giới thiệu lộ trình ôn thi toán CSCA chi tiết cho học sinh Việt Nam.',
    '## Cấu trúc môn Toán CSCA',
    '### Các chuyên đề trọng tâm',
    'Kiến thức toán học '.repeat(350),
    'Bạn có thể luyện tập thêm tại [đề thi thử CSCA](/de-thi-thu-csca) và [ôn thi Toán CSCA](/on-thi-toan-csca).',
    '## Câu hỏi thường gặp',
    '### Đề thi Toán CSCA có khó không?',
    'Đề thi Toán CSCA tập trung vào nền tảng THPT kết hợp thuật ngữ tiếng Trung học thuật nên cần luyện từ vựng sớm.',
    '### Cần bao lâu để ôn Toán CSCA?',
    'Thông thường thí sinh cần từ 2 đến 3 tháng luyện đều đặn kết hợp làm đề mô phỏng mỗi tuần.',
  ].join('\n\n');

  const goodPost = {
    primary_keyword: 'ôn thi toán CSCA',
    title: 'Lộ trình ôn thi toán CSCA chi tiết cho người mới bắt đầu',
    meta_title: 'Lộ trình ôn thi toán CSCA chi tiết từ số 0 đạt điểm cao',
    meta_description: 'Hướng dẫn lộ trình ôn thi toán CSCA đầy đủ cấu trúc đề, từ vựng toán tiếng Trung và chiến thuật làm bài hiệu quả nhất cho học sinh Việt Nam.',
    slug: 'lo-trinh-on-thi-toan-csca-chi-tiet',
    excerpt: 'Tổng hợp lộ trình ôn thi toán CSCA từng giai đoạn giúp bạn làm chủ kiến thức và thuật ngữ tiếng Trung.',
    content: body,
    cover_image: 'https://images.unsplash.com/photo-123',
    cover_image_alt: 'Học sinh ôn thi toán CSCA',
  };

  const passResult = seoBlogService.evaluateQualityGate(goodPost, {
    allowedPaths: allowed,
    cannibalizationResult: { conflict: false, exactConflict: false, posts: [] },
    minScore: 85,
    minWords: 1000,
  });
  assert.equal(passResult.passed, true, `Expected quality gate pass, got reasons: ${passResult.reasons.join('; ')}`);
  assert.equal(passResult.score, 100);
  assert.equal(passResult.faqCount, 2);
  assert.equal(passResult.validInternalLinks, 2);

  const badResult = seoBlogService.evaluateQualityGate(
    { ...goodPost, cover_image: '', content: 'Ngắn quá.' },
    { allowedPaths: allowed, cannibalizationResult: { conflict: false, exactConflict: false, posts: [] } },
  );
  assert.equal(badResult.passed, false);
  assert.ok(badResult.reasons.length >= 3);
});
