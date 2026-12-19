const ALL_SUBJECTS = '*';

const SUBJECT_SLUG_TO_CODE = Object.freeze({
  toan: 'MATH',
  'toan-hoc': 'MATH',
  math: 'MATH',
  mathematics: 'MATH',
  'vat-ly': 'PHYSICS',
  'vat-li': 'PHYSICS',
  physics: 'PHYSICS',
  'hoa-hoc': 'CHEMISTRY',
  hoa: 'CHEMISTRY',
  chemistry: 'CHEMISTRY',
  'tieng-trung-tn': 'CHINESE_SCI',
  'tieng-trung-tu-nhien': 'CHINESE_SCI',
  'chinese-sci': 'CHINESE_SCI',
  chinese_sci: 'CHINESE_SCI',
  tttn: 'CHINESE_SCI',
  'tieng-trung-xh': 'CHINESE_SOC',
  'tieng-trung-xa-hoi': 'CHINESE_SOC',
  'chinese-soc': 'CHINESE_SOC',
  chinese_soc: 'CHINESE_SOC',
  ttxh: 'CHINESE_SOC',
});

const SUBJECT_CODE_TO_SLUGS = Object.freeze({
  MATH: ['toan', 'toan-hoc', 'math', 'mathematics'],
  PHYSICS: ['vat-ly', 'vat-li', 'physics'],
  CHEMISTRY: ['hoa-hoc', 'hoa', 'chemistry'],
  CHINESE_SCI: ['tieng-trung-tn', 'tieng-trung-tu-nhien', 'chinese-sci', 'chinese_sci', 'tttn'],
  CHINESE_SOC: ['tieng-trung-xh', 'tieng-trung-xa-hoi', 'chinese-soc', 'chinese_soc', 'ttxh'],
});

const CANONICAL_SUBJECT_CODES = new Set(['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SCI', 'CHINESE_SOC']);

function normalizeTier(value) {
  const tier = String(value || '').trim().toLowerCase();
  if (tier === 'premium' || tier === 'pre') return 'premium';
  if (tier === 'vip') return 'vip';
  return 'basic';
}

function normalizeSubjectCode(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'ALL') return ALL_SUBJECTS;
  return normalized;
}

function resolveSubjectCode(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const upper = normalizeSubjectCode(raw);
  if (upper === ALL_SUBJECTS || CANONICAL_SUBJECT_CODES.has(upper)) {
    return upper;
  }
  const slug = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (SUBJECT_SLUG_TO_CODE[slug]) {
    return SUBJECT_SLUG_TO_CODE[slug];
  }
  const underscoreSlug = slug.replace(/-/g, '_');
  if (SUBJECT_SLUG_TO_CODE[underscoreSlug]) {
    return SUBJECT_SLUG_TO_CODE[underscoreSlug];
  }
  return null;
}

function isAdminRole(user) {
  const role = String(user?.role || '').trim().toLowerCase();
  return role === 'admin' || role === 'super_admin' || role.endsWith('_admin');
}

function normalizeSubjectList(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return [...new Set(list.map(normalizeSubjectCode).filter(Boolean))];
}

function hasAllSubjects(subjects) {
  return normalizeSubjectList(subjects).includes(ALL_SUBJECTS);
}

function isActiveVipLike(user) {
  if (!user) return false;
  const tier = normalizeTier(user.subscription_tier);
  const hasTier = user.is_vip === true || tier === 'vip' || tier === 'premium';
  const notExpired = !user.vip_expires_at || new Date(user.vip_expires_at) > new Date();
  return hasTier && notExpired;
}

function getEffectiveAllowedSubjects(user) {
  if (!isActiveVipLike(user)) return [];
  const tier = normalizeTier(user.subscription_tier);
  if (tier === 'premium') return [ALL_SUBJECTS];
  const subjects = normalizeSubjectList(user.vip_allowed_subjects);
  return subjects.length > 0 ? subjects : [ALL_SUBJECTS];
}

function canAccessSubject(user, subjectCode) {
  const subjects = getEffectiveAllowedSubjects(user);
  if (!subjectCode) return subjects.length > 0;
  const resolved = resolveSubjectCode(subjectCode) || normalizeSubjectCode(subjectCode);
  return hasAllSubjects(subjects) || subjects.includes(resolved);
}

function canAccessVipContent(user, contentTier = 'vip', subjectCode = null) {
  const requiredTier = normalizeTier(contentTier);
  if (requiredTier === 'basic') return true;
  if (!isActiveVipLike(user)) return false;

  const userTier = normalizeTier(user.subscription_tier);
  if (requiredTier === 'premium' && userTier !== 'premium') return false;
  return canAccessSubject(user, subjectCode);
}

function resolveSelectedSubjects(pkg, selectedSubjectCode) {
  const allowedSubjects = normalizeSubjectList(pkg?.allowed_subjects);
  if (normalizeTier(pkg?.tier) === 'premium' || hasAllSubjects(allowedSubjects)) {
    return [ALL_SUBJECTS];
  }

  if (pkg?.requires_subject_choice === true) {
    const selected = normalizeSubjectCode(selectedSubjectCode);
    if (!selected) {
      const error = new Error('Vui long chon mon hoc cho goi nay.');
      error.code = 'SUBJECT_REQUIRED';
      throw error;
    }
    if (!allowedSubjects.includes(selected)) {
      const error = new Error('Mon hoc khong nam trong goi da chon.');
      error.code = 'SUBJECT_NOT_ALLOWED';
      throw error;
    }
    return [selected];
  }

  return allowedSubjects.length > 0 ? allowedSubjects : [ALL_SUBJECTS];
}

module.exports = {
  ALL_SUBJECTS,
  SUBJECT_CODE_TO_SLUGS,
  normalizeTier,
  normalizeSubjectCode,
  resolveSubjectCode,
  isAdminRole,
  normalizeSubjectList,
  hasAllSubjects,
  isActiveVipLike,
  getEffectiveAllowedSubjects,
  canAccessSubject,
  canAccessVipContent,
  resolveSelectedSubjects,
};
