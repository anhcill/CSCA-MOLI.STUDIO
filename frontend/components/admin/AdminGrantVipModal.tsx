'use client';

import { useEffect, useRef, useState } from 'react';
import { adminApi } from '@/lib/api/admin';
import axios from '@/lib/utils/axios';
import { FaCrown } from 'react-icons/fa';
import { FiCheckCircle, FiClock, FiPlus, FiTrash2, FiUserPlus, FiX } from 'react-icons/fi';

export interface GrantModalPackage {
  id: number;
  name: string;
  tier: string;
  duration_days: number;
  price: number;
  subject_prices?: Record<string, number> | null;
  allowed_subjects?: string[];
  requires_subject_choice?: boolean;
  is_active: boolean;
}

interface UserSearchResult {
  id: number;
  email: string;
  full_name: string;
  is_active?: boolean;
}

interface QueuedGrantItem {
  key: string;
  label: string;
  packageId?: number;
  selectedSubjectCode?: string;
  durationDays?: number;
  tier?: 'vip' | 'premium';
  allowedSubjects?: string[];
}

export const SUBJECT_LABELS: Record<string, string> = {
  MATH: 'Toán',
  PHYSICS: 'Vật lý',
  CHEMISTRY: 'Hóa học',
  CHINESE_SOC: 'Tiếng Trung Xã hội',
  CHINESE_SCI: 'Tiếng Trung Tự nhiên',
  '*': 'Tất cả môn',
};

const ALL_SUBJECT_CODES = ['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SOC', 'CHINESE_SCI'] as const;

const REASON_PRESETS = [
  'Học viên lớp Live',
  'Học viên khóa Record',
  'Event tặng thưởng',
  'Chuyển khoản thủ công',
  'Bù lỗi hệ thống',
  'Hỗ trợ gia hạn',
  'Nội bộ / Test',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
  open: boolean;
  packages: GrantModalPackage[];
  onClose: () => void;
  onGranted: () => void;
}

export default function AdminGrantVipModal({ open, packages, onClose, onGranted }: Props) {
  const [grantEmail, setGrantEmail] = useState('');
  const [grantFullName, setGrantFullName] = useState('');
  const [selectedGrantUser, setSelectedGrantUser] = useState<UserSearchResult | null>(null);
  const [usePendingEmail, setUsePendingEmail] = useState(false);
  const [grantUserResults, setGrantUserResults] = useState<UserSearchResult[]>([]);
  const [grantUserSearching, setGrantUserSearching] = useState(false);
  const [showGrantUserResults, setShowGrantUserResults] = useState(false);

  const [grantPackageId, setGrantPackageId] = useState('');
  const [grantSubjectCode, setGrantSubjectCode] = useState('');
  const [grantCustomDays, setGrantCustomDays] = useState('');
  const [grantTier, setGrantTier] = useState<'vip' | 'premium'>('vip');
  const [customSubjects, setCustomSubjects] = useState<string[]>([]);
  const [queuedItems, setQueuedItems] = useState<QueuedGrantItem[]>([]);

  const [grantReason, setGrantReason] = useState('');
  const [keepOpenAfterGrant, setKeepOpenAfterGrant] = useState(true);
  const [grantLoading, setGrantLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'pending' | 'error'; text: string } | null>(null);

  const grantUserSearchRequest = useRef(0);

  useEffect(() => {
    if (!open || selectedGrantUser || usePendingEmail || grantEmail.trim().length < 2) {
      grantUserSearchRequest.current += 1;
      setGrantUserResults([]);
      setGrantUserSearching(false);
      return;
    }

    const requestId = ++grantUserSearchRequest.current;
    const timer = window.setTimeout(async () => {
      setGrantUserSearching(true);
      try {
        const data = await adminApi.getUsers({ page: 1, limit: 8, search: grantEmail.trim() });
        if (grantUserSearchRequest.current === requestId) {
          setGrantUserResults(data.users || []);
          setShowGrantUserResults(true);
        }
      } catch {
        if (grantUserSearchRequest.current === requestId) setGrantUserResults([]);
      } finally {
        if (grantUserSearchRequest.current === requestId) setGrantUserSearching(false);
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [grantEmail, selectedGrantUser, usePendingEmail, open]);

  if (!open) return null;

  const trimmedEmail = grantEmail.trim();
  const isEmailValid = EMAIL_RE.test(trimmedEmail);
  const exactMatchUser = grantUserResults.find(
    (u) => u.email.toLowerCase() === trimmedEmail.toLowerCase()
  );

  const buildCurrentDraftItem = (): QueuedGrantItem | null => {
    if (grantPackageId) {
      const pkg = packages.find((p) => String(p.id) === grantPackageId);
      if (!pkg) return null;
      const subjectLabel = grantSubjectCode ? ` - ${SUBJECT_LABELS[grantSubjectCode] || grantSubjectCode}` : '';
      return {
        key: `pkg:${pkg.id}:${grantSubjectCode || 'all'}:${Date.now()}:${Math.random()}`,
        label: `${pkg.name}${subjectLabel} (${(pkg.tier || 'vip').toUpperCase()} · ${pkg.duration_days} ngày)`,
        packageId: pkg.id,
        selectedSubjectCode: grantSubjectCode || undefined,
      };
    }

    const parsedDays = parseInt(grantCustomDays, 10);
    if (Number.isFinite(parsedDays) && parsedDays >= 1) {
      const subjLabel = grantTier === 'premium' || customSubjects.length === 0
        ? 'Tất cả môn'
        : customSubjects.map((s) => SUBJECT_LABELS[s] || s).join(', ');
      return {
        key: `custom:${grantTier}:${parsedDays}:${customSubjects.join(',')}:${Date.now()}:${Math.random()}`,
        label: `${grantTier === 'premium' ? 'Pre / Premium' : 'VIP'} ${parsedDays} ngày (${subjLabel})`,
        durationDays: parsedDays,
        tier: grantTier,
        allowedSubjects: grantTier === 'premium' || customSubjects.length === 0 ? ['*'] : customSubjects,
      };
    }
    return null;
  };

  const resetPackageDraft = () => {
    setGrantPackageId('');
    setGrantSubjectCode('');
    setGrantCustomDays('');
    setGrantTier('vip');
    setCustomSubjects([]);
  };

  const resetTargetUser = () => {
    setGrantEmail('');
    setGrantFullName('');
    setSelectedGrantUser(null);
    setUsePendingEmail(false);
    setGrantUserResults([]);
    setShowGrantUserResults(false);
    setQueuedItems([]);
    resetPackageDraft();
  };

  const handleAddToQueue = () => {
    const draft = buildCurrentDraftItem();
    if (!draft) {
      setFeedback({ type: 'error', text: 'Hãy chọn một gói VIP hoặc nhập số ngày tùy chỉnh (>= 1) trước khi thêm.' });
      return;
    }
    setQueuedItems((prev) => [...prev, draft]);
    resetPackageDraft();
    setFeedback(null);
  };

  const toggleCustomSubject = (code: string) => {
    setCustomSubjects((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  };

  const handleSubmit = async () => {
    setFeedback(null);
    if (!trimmedEmail || !isEmailValid) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập đúng định dạng email người dùng.' });
      return;
    }
    if (!selectedGrantUser && !usePendingEmail) {
      if (exactMatchUser) {
        setSelectedGrantUser(exactMatchUser);
      } else {
        setFeedback({
          type: 'error',
          text: 'Hãy chọn người dùng từ danh sách tìm kiếm, hoặc bấm "Cấp VIP chờ kích hoạt" cho email chưa đăng ký.',
        });
        return;
      }
    }

    const draft = buildCurrentDraftItem();
    const itemsToGrant = draft ? [...queuedItems, draft] : [...queuedItems];
    if (itemsToGrant.length === 0) {
      setFeedback({ type: 'error', text: 'Vui lòng chọn ít nhất 1 gói VIP hoặc nhập số ngày tùy chỉnh.' });
      return;
    }

    setGrantLoading(true);
    try {
      const payload = {
        email: trimmedEmail,
        fullName: usePendingEmail ? grantFullName.trim() || undefined : undefined,
        reason: grantReason.trim(),
        allowPending: true,
        items: itemsToGrant.map((it) => ({
          packageId: it.packageId,
          selectedSubjectCode: it.selectedSubjectCode,
          durationDays: it.durationDays,
          tier: it.tier,
          allowedSubjects: it.allowedSubjects,
        })),
      };

      const res = await axios.post('/admin/vip/users/grant', payload);
      const isPending = res.data?.status === 'pending_created';
      const successMsg = res.data?.message || 'Cấp VIP thành công!';

      onGranted();

      if (keepOpenAfterGrant) {
        setQueuedItems([]);
        resetPackageDraft();
        setFeedback({
          type: isPending ? 'pending' : 'success',
          text: `${successMsg}. Bạn có thể cấp tiếp gói khác cho người này hoặc đổi sang email khác.`,
        });
      } else {
        resetTargetUser();
        setGrantReason('');
        setFeedback(null);
        onClose();
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Lỗi cấp VIP. Vui lòng thử lại.',
      });
    } finally {
      setGrantLoading(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-2.5 text-sm text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-violet-500 outline-none disabled:bg-gray-100 dark:disabled:bg-slate-800/70 disabled:text-gray-400 dark:disabled:text-slate-500';

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-lg max-h-[92vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-slate-700 shrink-0">
          <h2 className="text-lg font-bold flex items-center gap-2 text-gray-900 dark:text-slate-100">
            <FaCrown className="text-yellow-500" /> Cấp VIP Thủ công
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-lg transition-colors">
            <FiX size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'border-emerald-300 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                  : feedback.type === 'pending'
                    ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                    : 'border-red-300 dark:border-red-700/70 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
              }`}>
              {feedback.type === 'pending' ? (
                <FiClock className="shrink-0 mt-0.5" size={14} />
              ) : (
                <FiCheckCircle className="shrink-0 mt-0.5" size={14} />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Target Email */}
          <div className="relative">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-semibold text-gray-700 dark:text-slate-200">
                Email người dùng *
              </label>
              {(selectedGrantUser || usePendingEmail) && (
                <button
                  type="button"
                  onClick={resetTargetUser}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline">
                  Đổi người dùng khác
                </button>
              )}
            </div>
            <input
              type="email"
              value={grantEmail}
              onChange={(e) => {
                setGrantEmail(e.target.value);
                setSelectedGrantUser(null);
                setUsePendingEmail(false);
                setShowGrantUserResults(true);
                setFeedback(null);
              }}
              onFocus={() => setShowGrantUserResults(true)}
              placeholder="Gõ email hoặc tên người dùng"
              autoComplete="off"
              className={`${inputClass} ${
                selectedGrantUser
                  ? 'border-emerald-400 dark:border-emerald-500'
                  : usePendingEmail
                    ? 'border-amber-400 dark:border-amber-500'
                    : ''
              }`}
            />

            {selectedGrantUser && (
              <p className="mt-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <FiCheckCircle size={13} />
                Đã chọn tài khoản: {selectedGrantUser.full_name || 'Chưa đặt tên'} ({selectedGrantUser.email})
              </p>
            )}

            {usePendingEmail && (
              <div className="mt-2 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <FiUserPlus size={14} />
                  Chế độ VIP chờ kích hoạt (email chưa có tài khoản)
                </p>
                <p className="text-[11px] text-amber-700 dark:text-amber-400/90">
                  Hệ thống sẽ gửi email mời đăng ký/đăng nhập. Ngay khi học viên vào web bằng email này, VIP sẽ tự động kích hoạt.
                </p>
                <input
                  type="text"
                  value={grantFullName}
                  onChange={(e) => setGrantFullName(e.target.value)}
                  placeholder="Tên học viên (không bắt buộc)"
                  className={inputClass}
                />
              </div>
            )}

            {!selectedGrantUser && !usePendingEmail && showGrantUserResults && trimmedEmail.length >= 2 && (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 shadow-xl">
                {grantUserSearching ? (
                  <p className="px-3 py-2.5 text-sm text-gray-400">Đang tìm người dùng...</p>
                ) : (
                  <>
                    {grantUserResults.map((result) => (
                      <button
                        key={result.id}
                        type="button"
                        onClick={() => {
                          setGrantEmail(result.email);
                          setSelectedGrantUser(result);
                          setUsePendingEmail(false);
                          setShowGrantUserResults(false);
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-violet-50 dark:hover:bg-slate-800">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-gray-800 dark:text-slate-100">
                            {result.full_name || 'Chưa đặt tên'}
                          </span>
                          <span className="block truncate text-xs text-gray-500 dark:text-slate-400">
                            {result.email}
                          </span>
                        </span>
                        {result.is_active === false && (
                          <span className="shrink-0 text-[10px] font-bold text-red-500">Đã khóa</span>
                        )}
                      </button>
                    ))}
                    {grantUserResults.length === 0 && (
                      <p className="px-3 py-2 text-xs text-gray-400">
                        Không tìm thấy tài khoản nào khớp &ldquo;{trimmedEmail}&rdquo;.
                      </p>
                    )}
                    {isEmailValid && !exactMatchUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setUsePendingEmail(true);
                          setSelectedGrantUser(null);
                          setShowGrantUserResults(false);
                        }}
                        className="mt-1 flex w-full items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 px-3 py-2 text-left text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60">
                        <FiUserPlus className="shrink-0" size={14} />
                        <span>
                          Cấp VIP chờ kích hoạt cho <strong>{trimmedEmail}</strong> (chưa có tài khoản)
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Queued Packages (for granting 2+ packages in one go) */}
          {queuedItems.length > 0 && (
            <div className="rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/70 dark:bg-violet-950/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-violet-700 dark:text-violet-300">
                  Danh sách gói sẽ cấp ({queuedItems.length})
                </span>
                <button
                  type="button"
                  onClick={() => setQueuedItems([])}
                  className="text-[11px] text-gray-500 hover:text-red-500">
                  Xóa hết
                </button>
              </div>
              <div className="space-y-1.5">
                {queuedItems.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-violet-200/80 dark:border-slate-700 px-2.5 py-1.5 text-xs">
                    <span className="font-medium text-gray-800 dark:text-slate-200 truncate">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => setQueuedItems((prev) => prev.filter((x) => x.key !== item.key))}
                      className="text-gray-400 hover:text-red-500 shrink-0">
                      <FiTrash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Package Picker */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-slate-200 mb-1.5">
              Chọn gói VIP
            </label>
            <select
              value={grantPackageId ? `${grantPackageId}${grantSubjectCode ? `:${grantSubjectCode}` : ''}` : ''}
              onChange={(e) => {
                const [packageId, subjectCode = ''] = e.target.value.split(':');
                setGrantPackageId(packageId);
                setGrantSubjectCode(subjectCode);
                if (packageId) setGrantCustomDays('');
              }}
              className={inputClass}>
              <option value="">— Chọn từ danh sách gói —</option>
              {packages.filter((pkg) => pkg.is_active).flatMap((pkg) => {
                const subjects = (pkg.allowed_subjects || []).filter((subject) => subject !== '*');
                if (pkg.requires_subject_choice && subjects.length > 0) {
                  return subjects.map((subject) => {
                    const subjectPrice = Number(pkg.subject_prices?.[subject]) || pkg.price;
                    return (
                      <option key={`${pkg.id}:${subject}`} value={`${pkg.id}:${subject}`}>
                        {pkg.name} - {SUBJECT_LABELS[subject] || subject} — {(pkg.tier || 'vip').toUpperCase()} — {pkg.duration_days} ngày — {subjectPrice.toLocaleString('vi-VN')}đ
                      </option>
                    );
                  });
                }
                return [(
                  <option key={pkg.id} value={pkg.id}>
                    {pkg.name} — {(pkg.tier || 'vip').toUpperCase()} — {pkg.duration_days} ngày — {pkg.price.toLocaleString('vi-VN')}đ
                  </option>
                )];
              })}
            </select>
          </div>

          <div className="text-center text-xs text-gray-400 font-medium">hoặc nhập số ngày tùy chỉnh</div>

          {/* Custom Tier & Days */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-gray-700 dark:text-slate-200 mb-1.5">
                Loại gói tùy chỉnh
              </label>
              <select
                value={grantTier}
                onChange={(e) => setGrantTier(e.target.value as 'vip' | 'premium')}
                disabled={!!grantPackageId}
                className={inputClass}>
                <option value="vip">VIP</option>
                <option value="premium">Pre / Premium (Full môn)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 dark:text-slate-200 mb-1.5">
                Số ngày tùy chỉnh
              </label>
              <input
                type="number"
                min={1}
                value={grantCustomDays}
                onChange={(e) => {
                  setGrantCustomDays(e.target.value);
                  if (e.target.value) {
                    setGrantPackageId('');
                    setGrantSubjectCode('');
                  }
                }}
                placeholder="VD: 7, 30, 90"
                disabled={!!grantPackageId}
                className={inputClass}
              />
            </div>
          </div>

          {/* Optional Subject Scopes for Custom VIP */}
          {!grantPackageId && grantTier === 'vip' && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
                Giới hạn môn học (để trống = mở tất cả môn)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_SUBJECT_CODES.map((code) => {
                  const active = customSubjects.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggleCustomSubject(code)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-violet-600 border-violet-600 text-white'
                          : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:border-violet-400'
                      }`}>
                      {SUBJECT_LABELS[code]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Add to queue button for multi-package grant */}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAddToQueue}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/60 transition-colors">
              <FiPlus size={13} />
              Thêm gói này để cấp nhiều gói cùng lúc
            </button>
          </div>

          {/* Reason + Quick Presets */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-slate-200 mb-1.5">Lý do</label>
            <input
              type="text"
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
              placeholder="Chọn lý do mẫu bên dưới hoặc tự nhập..."
              className={inputClass}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {REASON_PRESETS.map((preset) => {
                const isSelected = grantReason === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setGrantReason(preset)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      isSelected
                        ? 'bg-amber-500 border-amber-500 text-white'
                        : 'bg-gray-100 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:border-amber-400 dark:hover:border-amber-500'
                    }`}>
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Keep open toggle */}
          <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={keepOpenAfterGrant}
              onChange={(e) => setKeepOpenAfterGrant(e.target.checked)}
              className="w-4 h-4 rounded text-violet-600"
            />
            <span className="text-xs font-medium text-gray-600 dark:text-slate-300">
              Giữ mở cửa sổ sau khi cấp để cấp liên tiếp nhiều gói / nhiều học viên
            </span>
          </label>
        </div>

        {/* Footer */}
        <div className="flex gap-3 p-5 border-t border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/80 rounded-b-2xl shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 text-gray-600 dark:text-slate-300 font-semibold hover:bg-gray-200 dark:hover:bg-slate-800 rounded-xl transition-colors text-sm">
            Đóng
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={grantLoading}
            className="flex-1 px-4 py-2.5 bg-gradient-to-r from-yellow-500 to-orange-500 hover:from-yellow-600 hover:to-orange-600 text-white font-bold rounded-xl shadow transition-all text-sm disabled:opacity-60">
            {grantLoading
              ? 'Đang xử lý...'
              : usePendingEmail
                ? `Tạo VIP chờ (${queuedItems.length + (buildCurrentDraftItem() ? 1 : 0) || 1} gói)`
                : queuedItems.length > 0
                  ? `Xác nhận cấp (${queuedItems.length + (buildCurrentDraftItem() ? 1 : 0)} gói)`
                  : 'Xác nhận cấp VIP'}
          </button>
        </div>
      </div>
    </div>
  );
}
