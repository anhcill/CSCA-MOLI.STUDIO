const axios = require('axios');

const ALLOWED_TIKTOK_HOST_RE = /^(?:[a-z0-9-]+\.)*tiktok\.com$/i;
const VIDEO_ID_FROM_PATH_RE = /\/(?:video|photo|v)\/(\d{10,25})/i;
const LONG_DIGIT_ID_RE = /\b(\d{15,25})\b/;
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"'`]+/i;

function isAllowedTikTokHostname(hostname) {
  return Boolean(hostname && ALLOWED_TIKTOK_HOST_RE.test(String(hostname).trim()));
}

function extractTikTokUrlFromText(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(URL_IN_TEXT_RE);
  if (!match) return null;
  // Strip trailing punctuation often included when copying share text
  return match[0].replace(/[),.;!?]+$/, '');
}

function extractTikTokVideoId(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (/^\d{10,25}$/.test(trimmed)) return trimmed;

  const pathMatch = trimmed.match(VIDEO_ID_FROM_PATH_RE);
  if (pathMatch?.[1]) return pathMatch[1];

  const longNumMatch = trimmed.match(LONG_DIGIT_ID_RE);
  if (longNumMatch?.[1]) return longNumMatch[1];

  return null;
}

function inferCategoryFromText(text) {
  const lower = String(text || '').toLowerCase();
  if (/học bổng|hoc bong|du học|du hoc|thanh hoa|bắc kinh|trúng tuyển|scholarship/.test(lower)) {
    return 'scholarship';
  }
  if (/pomodoro|tips|mẹo|meo|phương pháp|phuong phap|cách học|cach hoc|deep work/.test(lower)) {
    return 'tips';
  }
  if (/ôn thi|on thi|thức khuya|thuc khuya|2h|3h|giải đề|giai de|csca|kỳ thi|exam/.test(lower)) {
    return 'exam';
  }
  return 'discipline';
}

function extractHandleFromUrl(urlStr) {
  const match = String(urlStr || '').match(/tiktok\.com\/(@[A-Za-z0-9._-]+)/i);
  return match?.[1] || null;
}

async function followTikTokRedirects(urlStr) {
  let currentUrl = urlStr;
  for (let hop = 0; hop < 6; hop++) {
    let parsed;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new Error('Link TikTok không hợp lệ');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !isAllowedTikTokHostname(parsed.hostname)) {
      throw new Error('Chỉ hỗ trợ đường dẫn từ tiktok.com');
    }

    const directId = extractTikTokVideoId(currentUrl);
    if (directId) {
      return { finalUrl: currentUrl, videoId: directId };
    }

    const response = await axios.get(currentUrl, {
      maxRedirects: 0,
      timeout: 8000,
      validateStatus: (status) => status >= 200 && status < 400,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (response.status >= 300 && response.status < 400 && response.headers?.location) {
      const nextUrl = new URL(response.headers.location, currentUrl).toString();
      currentUrl = nextUrl;
      continue;
    }

    // Check canonical / embedded ID in HTML if TikTok served an interstitial page
    const body = typeof response.data === 'string' ? response.data : '';
    const htmlMatch =
      body.match(/https?:\/\/(?:www\.)?tiktok\.com\/@[^"'\\s<>]+\/(?:video|photo)\/(\d{10,25})/i) ||
      body.match(/"(?:itemId|videoId|id)"\s*:\s*"(\d{15,25})"/i);
    if (htmlMatch?.[1]) {
      return {
        finalUrl: htmlMatch[0].startsWith('http') ? htmlMatch[0] : currentUrl,
        videoId: htmlMatch[1],
      };
    }
    break;
  }

  return { finalUrl: currentUrl, videoId: extractTikTokVideoId(currentUrl) };
}

async function fetchTikTokOEmbed(canonicalUrl) {
  try {
    const res = await axios.get('https://www.tiktok.com/oembed', {
      params: { url: canonicalUrl },
      timeout: 6000,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (res.data && typeof res.data === 'object') {
      return {
        title: typeof res.data.title === 'string' ? res.data.title.trim() : '',
        authorName: typeof res.data.author_name === 'string' ? res.data.author_name.trim() : '',
        authorUrl: typeof res.data.author_url === 'string' ? res.data.author_url.trim() : '',
        thumbnailUrl: typeof res.data.thumbnail_url === 'string' ? res.data.thumbnail_url.trim() : '',
      };
    }
  } catch {
    // oEmbed is optional metadata enhancement; never fail resolution if oEmbed is unreachable
  }
  return null;
}

/**
 * Resolves ANY TikTok input:
 * - Full URL: https://www.tiktok.com/@user/video/739...
 * - Photo/mobile URL: https://m.tiktok.com/v/739..., /photo/739...
 * - Short share URL: https://vt.tiktok.com/ZS.../, https://vm.tiktok.com/ZM.../, https://www.tiktok.com/t/ZT.../
 * - Share text containing a TikTok URL
 * - Raw numeric video ID
 */
async function resolveTikTokInput(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Vui lòng dán link hoặc ID video TikTok');
  }

  // 1. Raw numeric video ID
  if (/^\d{10,25}$/.test(trimmed)) {
    const canonicalUrl = `https://www.tiktok.com/@tiktok/video/${trimmed}`;
    const oembed = await fetchTikTokOEmbed(canonicalUrl);
    return {
      id: trimmed,
      canonicalUrl,
      title: oembed?.title ? oembed.title.slice(0, 220) : '',
      creator: oembed?.authorName || '',
      creatorHandle: extractHandleFromUrl(oembed?.authorUrl) || '',
      category: inferCategoryFromText(oembed?.title || ''),
      thumbnailUrl: oembed?.thumbnailUrl || null,
    };
  }

  // 2. Extract URL from raw input or share text
  const extractedUrl = extractTikTokUrlFromText(trimmed);
  if (!extractedUrl) {
    const fallbackId = extractTikTokVideoId(trimmed);
    if (!fallbackId) {
      throw new Error('Không nhận diện được link TikTok hợp lệ');
    }
    const canonicalUrl = `https://www.tiktok.com/@tiktok/video/${fallbackId}`;
    const oembed = await fetchTikTokOEmbed(canonicalUrl);
    return {
      id: fallbackId,
      canonicalUrl,
      title: oembed?.title ? oembed.title.slice(0, 220) : '',
      creator: oembed?.authorName || '',
      creatorHandle: extractHandleFromUrl(oembed?.authorUrl) || '',
      category: inferCategoryFromText(oembed?.title || ''),
      thumbnailUrl: oembed?.thumbnailUrl || null,
    };
  }

  // 3. Follow short-link redirects safely (SSRF-protected allowlist)
  const { finalUrl, videoId } = await followTikTokRedirects(extractedUrl);
  if (!videoId) {
    throw new Error('Không tìm thấy mã video từ link TikTok này. Hãy thử copy lại link chia sẻ.');
  }

  const handleFromUrl = extractHandleFromUrl(finalUrl);
  const canonicalUrl = handleFromUrl
    ? `https://www.tiktok.com/${handleFromUrl}/video/${videoId}`
    : `https://www.tiktok.com/@tiktok/video/${videoId}`;

  const oembed = await fetchTikTokOEmbed(canonicalUrl);

  return {
    id: videoId,
    canonicalUrl,
    title: oembed?.title ? oembed.title.slice(0, 220) : '',
    creator: oembed?.authorName || '',
    creatorHandle: handleFromUrl || extractHandleFromUrl(oembed?.authorUrl) || '',
    category: inferCategoryFromText(oembed?.title || ''),
    thumbnailUrl: oembed?.thumbnailUrl || null,
  };
}

module.exports = {
  isAllowedTikTokHostname,
  extractTikTokUrlFromText,
  extractTikTokVideoId,
  inferCategoryFromText,
  resolveTikTokInput,
};
