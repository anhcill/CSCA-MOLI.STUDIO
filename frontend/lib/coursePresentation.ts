type CourseProfileMode = string | null | undefined;

const INTERNAL_PROFILE_WORDING = /\b(?:live\s*mirror|mirror|live\s*&\s*tự học)\b|bản ghi lớp live|kế thừa/i;

export function formatSyncedLessonTitle(title: string): string {
  const original = title.trim();
  const topic = original.replace(/^(?:\d+(?:\.\d+)+\s+)?Buổi(?:\s+học)?\s+\d+\s*(?:[:：\-–—]\s*|\.\s+|\.?$)/iu, '');
  return topic || 'Bài học';
}

export const COURSE_FALLBACK_COVERS: readonly string[] = [
  '/images/banner/campus-01.jpg',
  '/images/banner/campus-02.jpg',
  '/images/banner/campus-03.jpg',
  '/images/banner/campus-04.jpg',
  '/images/banner/campus-05.jpg',
  '/images/banner/campus-06.jpg',
  '/images/banner/campus-07.jpg',
  '/images/banner/campus-08.jpg',
  '/images/banner/campus-09.jpg',
  '/images/banner/campus-10.jpg',
  '/images/banner/campus-11.jpg',
  '/images/banner/campus-12.jpg',
  '/images/banner/campus-13.jpg',
  '/images/banner/campus-14.jpg',
];

export const SUBJECT_DEFAULT_COVERS: Record<string, string> = {
  MATH: '/images/banner/campus-01.jpg',
  PHYSICS: '/images/banner/campus-07.jpg',
  CHEMISTRY: '/images/banner/campus-04.jpg',
  CHINESE_SCI: '/images/banner/campus-09.jpg',
  CHINESE_SOC: '/images/banner/campus-12.jpg',
};

const DEFAULT_FALLBACK_COVER = '/images/banner/campus-14.jpg';

function hashCoverSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function resolveCourseCoverImage(
  thumbnailUrl: string | null | undefined,
  subjectCode?: string | null,
  seed?: string | number | null,
): string {
  const explicit = String(thumbnailUrl || '').trim();
  if (explicit) return explicit;
  const seedText = seed == null ? '' : String(seed).trim();
  if (seedText) {
    const idx = hashCoverSeed(seedText) % COURSE_FALLBACK_COVERS.length;
    return COURSE_FALLBACK_COVERS[idx];
  }
  const code = String(subjectCode || '').trim().toUpperCase();
  return SUBJECT_DEFAULT_COVERS[code] || DEFAULT_FALLBACK_COVER;
}

/**
 * Assigns distinct fallback cover images across a visible list of courses
 * so adjacent cards do not repeat the same campus background.
 */
export function resolveDistinctCourseCoverMap<
  T extends { id: number | string; slug?: string | null; title?: string | null; thumbnailUrl?: string | null; subjectCode?: string | null },
>(courses: T[]): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  const poolSize = COURSE_FALLBACK_COVERS.length;

  for (const course of courses) {
    const key = String(course.id);
    const explicit = String(course.thumbnailUrl || '').trim();
    if (explicit) {
      result.set(key, explicit);
      used.add(explicit);
      continue;
    }

    const seed = `${course.id}:${course.slug || ''}:${course.title || ''}`;
    const startIdx = hashCoverSeed(seed) % poolSize;
    let chosen = COURSE_FALLBACK_COVERS[startIdx];

    for (let step = 0; step < poolSize; step += 1) {
      const candidate = COURSE_FALLBACK_COVERS[(startIdx + step * 3) % poolSize];
      if (!used.has(candidate)) {
        chosen = candidate;
        break;
      }
    }

    used.add(chosen);
    result.set(key, chosen);
  }

  return result;
}

export function publicCourseModeLabel(mode: CourseProfileMode): string {
  return String(mode || '').toUpperCase() === 'MIRROR'
    ? 'Khóa học video'
    : 'Khóa học tự học';
}

export function publicCourseProfileLabel(
  value: string | null | undefined,
  mode: CourseProfileMode,
): string {
  const label = String(value || '').trim();
  if (!label || INTERNAL_PROFILE_WORDING.test(label)) {
    return publicCourseModeLabel(mode);
  }
  return label;
}
