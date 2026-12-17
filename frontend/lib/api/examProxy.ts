// Run the two read-only exam endpoints beside the backend when called via /api.
// Browser requests already using NEXT_PUBLIC_API_URL keep going directly to Railway.
export async function readExamList(request: Request, subjectCode?: string) {
  const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
  const api = base.endsWith('/api') ? base : base + '/api';
  const source = new URL(request.url);
  const headers = new Headers({ Accept: 'application/json' });
  if (subjectCode !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(subjectCode)) {
    return Response.json({ success: false }, { status: 400 });
  }
  const path = subjectCode ? '/subjects/' + subjectCode + '/exams' : '/exams/lobby';
  const target = new URL(api + path, source.origin);
  if (target.origin === source.origin) return new Response(null, { status: 502 });
  if (subjectCode) {
    const slug = source.searchParams.get('subjectSlug');
    if (slug) target.searchParams.set('subjectSlug', slug);
    for (const name of ['authorization', 'x-device-id']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
  }

  const started = performance.now();
  try {
    const response = await fetch(target, {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
    });
    const output = new Headers({
      'Content-Type': response.headers.get('content-type') || 'application/json',
      'Cache-Control': 'private, no-store',
      'Server-Timing': 'railway;dur=' + Math.round(performance.now() - started),
    });
    const retry = response.headers.get('retry-after');
    if (retry) output.set('Retry-After', retry);
    return new Response(response.body, { status: response.status, headers: output });
  } catch {
    return Response.json({ success: false, message: 'Chưa tải được danh sách đề. Vui lòng thử lại.' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
