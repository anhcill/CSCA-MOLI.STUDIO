'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import DeletionReview from '@/components/privacy/DeletionReview';
import AdminLayout from '@/components/layout/AdminLayout';
import { useAuthStore } from '@/lib/store/authStore';
import {
  adminApi,
  type AdminRoleOption,
  type AdminUserDevicesData,
  type AdminUserCourseAccessData,
} from '@/lib/api/admin';
import { hasPermission } from '@/lib/utils/permissions';
import axios from '@/lib/utils/axios';
import {
  FiTrash2, FiChevronLeft, FiChevronRight,
  FiSearch, FiEdit2, FiX, FiBookOpen,
  FiLock, FiUnlock, FiActivity, FiMonitor, FiAlertTriangle, FiPlus, FiExternalLink,
} from 'react-icons/fi';

interface User {
  id: number;
  email: string;
  full_name: string;
  role: 'student' | 'admin';
  admin_roles?: string[];
  primary_admin_role?: string | null;
  created_at: string;
  total_attempts: number;
  is_vip?: boolean;
  is_active?: boolean;
  vip_expires_at?: string | null;
  subscription_tier?: string;
}

interface Pagination { currentPage: number; totalPages: number; totalUsers: number; limit: number; }
interface UserActivity {
  id: number;
  user_id: number;
  action: string;
  metadata: Record<string, any>;
  ip_address: string | null;
  created_at: string;
  user_name?: string;
  user_email?: string;
}
interface ActivityPagination { currentPage: number; totalPages: number; totalActivities: number; limit: number; }

const SUBJECT_NAMES: Record<string, string> = {
  MATH: 'Toán',
  PHYSICS: 'Vật lý',
  CHEMISTRY: 'Hóa học',
  CHINESE_SCI: 'Tiếng Trung TN',
  CHINESE_SOC: 'Tiếng Trung XH',
};

function DeviceModal({
  user,
  data,
  onClose,
  onRevoke,
  onReset,
}: {
  user: User;
  data: AdminUserDevicesData;
  onClose: () => void;
  onRevoke: (id: number) => void;
  onReset: () => void;
}) {
  const activeRemembered = (data.rememberedDevices || []).filter((device) => !device.revoked_at);
  const activeSessions = data.activeSessions || [];
  const isLocked = Boolean(data.user?.device_limit_locked_at || data.user?.is_banned);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="font-bold text-gray-900">Thiết bị & Phiên đăng nhập — {user.full_name}</h2>
            <p className="text-xs text-gray-500">
              {data.policy.paid
                ? `Tài khoản có gói trả phí · Giới hạn tối đa ${data.policy.maxDevices ?? 2} thiết bị ghi nhớ`
                : 'Tài khoản miễn phí · Theo dõi phiên đăng nhập hiện tại'}
            </p>
          </div>
          <button onClick={onClose} className="rounded-xl p-2 text-gray-500 hover:bg-gray-100">
            <FiX size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {(isLocked || (data.user?.device_limit_attempts ?? 0) > 0) && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <FiAlertTriangle className="mt-0.5 shrink-0 text-amber-600" size={16} />
              <div>
                <p className="font-bold">
                  {isLocked ? 'Tài khoản đang bị tạm khóa do vượt giới hạn thiết bị!' : 'Cảnh báo vượt thiết bị'}
                </p>
                <p className="mt-0.5">
                  Số lần đăng nhập vượt thiết bị: <strong>{data.user?.device_limit_attempts ?? 0}</strong>
                  {data.user?.device_limit_locked_at &&
                    ` · Khóa lúc ${new Date(data.user.device_limit_locked_at).toLocaleString('vi-VN')}`}
                </p>
                <p className="mt-1">Bấm <strong>Xóa tất cả + mở khóa</strong> bên dưới để cấp lại slot thiết bị mới cho học viên.</p>
              </div>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-gray-500">
              Thiết bị ghi nhớ ({activeRemembered.length})
            </h3>
            {activeRemembered.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-400">
                Chưa có thiết bị ghi nhớ nào.
              </p>
            ) : (
              <div className="space-y-2">
                {activeRemembered.map((device) => (
                  <div key={device.id} className="flex items-center justify-between rounded-xl border border-gray-200 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-800">
                        {device.device_type === 'mobile' ? '📱 Điện thoại' : '💻 Máy tính'}
                      </p>
                      <p className="truncate text-xs text-gray-500">
                        {device.browser || device.device_info || 'Trình duyệt'} · IP {device.ip_address || '—'}
                      </p>
                      <p className="text-xs text-gray-400">
                        Hoạt động gần nhất: {device.last_seen_at ? new Date(device.last_seen_at).toLocaleString('vi-VN') : '—'}
                      </p>
                    </div>
                    <button
                      onClick={() => onRevoke(device.id)}
                      className="ml-3 shrink-0 rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      Xóa thiết bị
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-gray-500">
              Phiên đang đăng nhập ({activeSessions.length})
            </h3>
            {activeSessions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-400">
                Không có phiên đăng nhập nào đang hoạt động.
              </p>
            ) : (
              <div className="space-y-2">
                {activeSessions.map((session) => (
                  <div key={session.id} className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 text-xs text-gray-600">
                    <p className="font-semibold text-gray-800">
                      {session.device_type === 'mobile' ? 'Điện thoại' : 'Máy tính'} · {session.device_info || 'Phiên trình duyệt'}
                    </p>
                    <p className="mt-0.5 text-gray-400">
                      IP {session.ip_address || '—'} · Hoạt động: {session.last_active ? new Date(session.last_active).toLocaleString('vi-VN') : '—'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t bg-gray-50/60 px-6 py-4">
          <button
            onClick={onReset}
            className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700"
          >
            Xóa tất cả + mở khóa
          </button>
          <button onClick={onClose} className="rounded-xl border bg-white px-4 py-2 text-sm font-medium">
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

function CourseAccessModal({
  user,
  data,
  loading,
  onClose,
  onRefresh,
}: {
  user: User;
  data: AdminUserCourseAccessData | null;
  loading: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}) {
  const [courseId, setCourseId] = useState<number>(0);
  const [preset, setPreset] = useState<'30' | '90' | '180' | '365' | 'lifetime' | 'custom'>('90');
  const [customDate, setCustomDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    if (data?.courses?.length && !courseId) {
      setCourseId(data.courses[0].id);
    }
  }, [data, courseId]);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const payload: { courseId: number; durationDays?: number | null; expiresAt?: string | null } = { courseId };
      if (preset === 'lifetime') {
        payload.durationDays = null;
        payload.expiresAt = null;
      } else if (preset === 'custom') {
        if (!customDate) {
          setMsg({ text: 'Vui lòng chọn ngày hết hạn.', error: true });
          setBusy(false);
          return;
        }
        payload.expiresAt = new Date(customDate).toISOString();
      } else {
        payload.durationDays = Number(preset);
      }
      await adminApi.grantUserCourseAccess(user.id, payload);
      setMsg({ text: 'Đã cấp quyền khóa học thành công!' });
      await onRefresh();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.message || 'Không thể cấp quyền khóa học.', error: true });
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (enrollmentId: number, title: string) => {
    if (busy || !confirm(`Thu hồi quyền học khóa "${title}" của ${user.full_name}?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminApi.revokeUserCourseAccess(user.id, enrollmentId);
      setMsg({ text: 'Đã thu hồi quyền học.' });
      await onRefresh();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.message || 'Không thể thu hồi quyền học.', error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="font-bold text-gray-900">Quyền Khóa học Video — {user.full_name}</h2>
            <p className="text-xs text-gray-500">{user.email} · Cấp hoặc thu hồi trực tiếp từng khóa học quay sẵn</p>
          </div>
          <button onClick={onClose} className="rounded-xl p-2 text-gray-500 hover:bg-gray-100">
            <FiX size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {msg && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs font-bold ${
                msg.error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {msg.text}
            </div>
          )}

          {loading || !data ? (
            <div className="flex justify-center py-10">
              <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-teal-600" />
            </div>
          ) : (
            <>
              <form onSubmit={handleGrant} className="space-y-4 rounded-2xl border border-teal-200 bg-teal-50/40 dark:bg-teal-950 p-4">
                <p className="text-xs font-black uppercase tracking-wider text-teal-800 dark:text-teal-200">
                  + Mở quyền khóa học mới / Gia hạn thêm
                </p>

                {data.courses.length === 0 ? (
                  <p className="text-sm text-gray-500">Chưa có khóa học nào trong hệ thống.</p>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-gray-700">Chọn khóa học</label>
                      <select
                        value={courseId}
                        onChange={(e) => setCourseId(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-teal-600"
                      >
                        {data.courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title} {c.subjectCode ? `(${SUBJECT_NAMES[c.subjectCode] || c.subjectCode})` : ''} {c.status !== 'published' ? `[${c.status}]` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700">Thời hạn sử dụng</label>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {([
                          ['30', '30 ngày'],
                          ['90', '90 ngày'],
                          ['180', '180 ngày'],
                          ['365', '1 năm'],
                          ['lifetime', 'Vĩnh viễn'],
                          ['custom', 'Chọn ngày'],
                        ] as const).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setPreset(val)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                              preset === val
                                ? 'border-teal-700 bg-teal-700 text-white'
                                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {preset === 'custom' && (
                        <input
                          type="datetime-local"
                          required
                          value={customDate}
                          onChange={(e) => setCustomDate(e.target.value)}
                          className="mt-2 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                        />
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={busy || !courseId}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <FiPlus size={14} /> {busy ? 'Đang lưu...' : 'Cấp quyền khóa học'}
                    </button>
                  </>
                )}
              </form>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Các khóa học của học viên ({data.enrollments.length})
                  </h3>
                  <Link href="/admin/video-commerce" className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 hover:underline">
                    Cấp theo Gói Video / Combo <FiExternalLink size={12} />
                  </Link>
                </div>

                {data.enrollments.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-gray-200 p-5 text-center text-sm text-gray-400">
                    Học viên chưa được cấp khóa học nào.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.enrollments.map((item) => {
                      const isActive = item.status === 'active' || item.status === 'completed';
                      return (
                        <div key={item.id} className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 p-3.5 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-bold text-gray-900">{item.title}</p>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  isActive
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.status === 'revoked'
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {item.status === 'active'
                                  ? 'Đang học'
                                  : item.status === 'completed'
                                    ? 'Hoàn thành'
                                    : item.status === 'revoked'
                                      ? 'Đã thu hồi'
                                      : 'Hết hạn'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-gray-500">
                              Nguồn: <strong>{item.source === 'admin' ? 'Admin cấp' : item.source}</strong> · Tiến độ: <strong>{item.progressPercent}%</strong> · Hạn:{' '}
                              <strong>{item.expiresAt ? new Date(item.expiresAt).toLocaleDateString('vi-VN') : 'Không giới hạn'}</strong>
                            </p>
                          </div>
                          {item.status !== 'revoked' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRevoke(item.id, item.title)}
                              className="shrink-0 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                            >
                              Thu hồi
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end border-t bg-gray-50/60 px-6 py-3.5">
          <button onClick={onClose} className="rounded-xl border bg-white px-4 py-2 text-sm font-medium">
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

const ACTION_LABELS: Record<string, string> = {
  login: 'Đăng nhập', logout: 'Đăng xuất', register: 'Đăng ký',
  google_login: 'Đăng nhập Google', facebook_login: 'Đăng nhập Facebook', exam_start: 'Bắt đầu thi',
  exam_submit: 'Nộp bài thi', 'admin.change_user_status': 'Đổi trạng thái',
  'admin.delete_user': 'Xóa user',
};
const ACTION_COLORS: Record<string, string> = {
  login: 'bg-blue-100 text-blue-700', logout: 'bg-gray-100 text-gray-600',
  register: 'bg-green-100 text-green-700', google_login: 'bg-red-100 text-red-700',
  facebook_login: 'bg-blue-100 text-blue-700',
  exam_start: 'bg-yellow-100 text-yellow-700', exam_submit: 'bg-purple-100 text-purple-700',
  'admin.change_user_status': 'bg-orange-100 text-orange-700',
  'admin.delete_user': 'bg-red-100 text-red-700',
};

function ActivityLogModal({ user, activities, pagination, loading, onClose, onLoadMore }: {
  user: User; activities: UserActivity[]; pagination: ActivityPagination;
  loading: boolean; onClose: () => void; onLoadMore: (page: number) => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-gradient-to-br from-cyan-500 to-blue-500 rounded-xl flex items-center justify-center text-white font-bold">
              {user.full_name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h2 className="font-bold text-gray-900 text-sm">Lịch sử hành vi — {user.full_name}</h2>
              <p className="text-xs text-gray-400">{pagination.totalActivities} hoạt động</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-xl text-gray-500 transition-colors">
            <FiX size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600" />
            </div>
          ) : activities.length === 0 ? (
            <p className="text-center text-gray-400 py-8">Chưa có hoạt động nào</p>
          ) : (
            activities.map(a => (
              <div key={a.id} className="flex items-start gap-3 p-3 rounded-xl hover:bg-gray-50 transition-colors">
                <span className={`mt-0.5 px-2 py-1 rounded-lg text-xs font-semibold shrink-0 ${ACTION_COLORS[a.action] || 'bg-gray-100 text-gray-600'}`}>
                  {ACTION_LABELS[a.action] || a.action}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-800 font-medium">{a.metadata?.examTitle || a.metadata?.details || '—'}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {new Date(a.created_at).toLocaleString('vi-VN')}
                    {a.ip_address && ` · ${a.ip_address}`}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
        {pagination.totalPages > 1 && (
          <div className="border-t px-6 py-3 flex justify-center gap-2 flex-shrink-0">
            {pagination.currentPage > 1 && (
              <button onClick={() => onLoadMore(pagination.currentPage - 1)} className="px-3 py-1.5 text-sm border rounded-lg hover:bg-gray-50">←</button>
            )}
            <span className="px-3 py-1.5 text-sm text-gray-500">{pagination.currentPage}/{pagination.totalPages}</span>
            {pagination.currentPage < pagination.totalPages && (
              <button onClick={() => onLoadMore(pagination.currentPage + 1)} className="px-3 py-1.5 text-sm border rounded-lg hover:bg-gray-50">→</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const ROLE_OPTIONS: AdminRoleOption[] = [
  { code: 'super_admin', label: 'Admin Tổng', color: 'red' },
  { code: 'user_admin', label: 'User Admin', color: 'blue' },
  { code: 'exam_admin', label: 'Exam Admin', color: 'purple' },
  { code: 'content_admin', label: 'Content Admin', color: 'green' },
  { code: 'forum_admin', label: 'Forum Admin', color: 'orange' },
  { code: 'report_admin', label: 'Report Admin', color: 'rose' },
  { code: 'roadmap_admin', label: 'Roadmap Admin', color: 'cyan' },
];

export default function AdminUsersPage() {
  const { user, isAuthenticated } = useAuthStore();
  const router = useRouter();
  const canManageAdminScopes = hasPermission(user, 'admin.super');
  const [users, setUsers] = useState<User[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ currentPage: 1, totalPages: 1, totalUsers: 0, limit: 20 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [editingRoles, setEditingRoles] = useState<User | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);
  const [activityUser, setActivityUser] = useState<User | null>(null);
  const [activities, setActivities] = useState<UserActivity[]>([]);
  const [, setActivityPage] = useState(1);
  const [activityLoading, setActivityLoading] = useState(false);
  const [deviceUser, setDeviceUser] = useState<User | null>(null);
  const [deviceData, setDeviceData] = useState<AdminUserDevicesData | null>(null);
  const [courseUser, setCourseUser] = useState<User | null>(null);
  const [courseAccessData, setCourseAccessData] = useState<AdminUserCourseAccessData | null>(null);
  const [courseAccessLoading, setCourseAccessLoading] = useState(false);
  const [activityPagination, setActivityPagination] = useState<ActivityPagination>({ currentPage: 1, totalPages: 1, totalActivities: 0, limit: 20 });
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const _token = typeof window !== 'undefined' ? sessionStorage.getItem('token') : null;
    if (!_token) {
      router.push('/');
      return;
    }
    if (isAuthenticated && !hasPermission(user, 'users.manage')) {
      router.push('/admin');
      return;
    }
    loadUsers(1);
  }, [isAuthenticated, user, router]);

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  const loadUsers = async (page = 1, query = search) => {
    try {
      setLoading(true);
      const normalizedSearch = query.trim();
      const data = await adminApi.getUsers({ page, limit: 20, search: normalizedSearch || undefined });
      setUsers(data.users || []);
      setPagination(data.pagination || { currentPage: 1, totalPages: 1, totalUsers: 0, limit: 20 });
    } catch {
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (q: string) => {
    setSearch(q);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => loadUsers(1, q), 400);
  };

  const handleToggleStatus = async (u: User) => {
    if (!confirm(`${u.is_active ? 'Khóa' : 'Mở khóa'} tài khoản "${u.full_name}"?`)) return;
    try {
      await adminApi.updateUserStatus(u.id, u.is_active ? 'blocked' : 'active');
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, is_active: !x.is_active } : x));
    } catch { alert('Lỗi cập nhật trạng thái'); }
  };

  const handleDelete = async (u: User) => {
    if (!confirm(`Xóa vĩnh viễn "${u.full_name}"?\nHành động này KHÔNG THỂ hoàn tác.`)) return;
    try {
      await adminApi.deleteUser(u.id);
      setUsers(prev => prev.filter(x => x.id !== u.id));
    } catch { alert('Lỗi xóa user'); }
  };

  const handleViewActivity = async (u: User) => {
    setActivityUser(u);
    setActivityPage(1);
    setActivityLoading(true);
    try {
      const res = await axios.get(`/admin/users/${u.id}/activities`, { params: { page: 1, limit: 20 } });
      setActivities(res.data.activities || res.data.data || []);
      setActivityPagination(res.data.pagination || { currentPage: 1, totalPages: 1, totalActivities: 0, limit: 20 });
    } catch { setActivities([]); }
    finally { setActivityLoading(false); }
  };

  const handleViewDevices = async (u: User) => {
    setDeviceUser(u);
    try {
      const result = await adminApi.getUserDevices(u.id);
      setDeviceData(result.data);
    } catch {
      setDeviceData({
        user: { id: u.id, email: u.email, full_name: u.full_name, role: u.role, device_limit_attempts: 0, device_limit_locked_at: null },
        policy: { paid: false, maxDevices: null },
        rememberedDevices: [],
        activeSessions: [],
      });
    }
  };

  const handleViewCourses = async (u: User) => {
    setCourseUser(u);
    setCourseAccessLoading(true);
    try {
      const result = await adminApi.getUserCourseAccess(u.id);
      setCourseAccessData(result.data);
    } catch {
      setCourseAccessData({ enrollments: [], courses: [] });
    } finally {
      setCourseAccessLoading(false);
    }
  };

  const refreshCourseAccess = async () => {
    if (!courseUser) return;
    const result = await adminApi.getUserCourseAccess(courseUser.id);
    setCourseAccessData(result.data);
  };

  const handleRevokeDevice = async (deviceId: number) => {
    if (!deviceUser || !confirm('Xóa thiết bị này khỏi tài khoản?')) return;
    await adminApi.revokeUserDevice(deviceUser.id, deviceId);
    await handleViewDevices(deviceUser);
  };

  const handleResetDevices = async () => {
    if (!deviceUser || !confirm('Xóa toàn bộ thiết bị ghi nhớ và mở khóa tài khoản?')) return;
    await adminApi.resetUserDevices(deviceUser.id);
    await handleViewDevices(deviceUser);
    alert('Đã reset thiết bị và mở khóa.');
  };

  const handleLoadMoreActivity = async (page: number) => {
    if (!activityUser) return;
    setActivityLoading(true);
    try {
      const res = await axios.get(`/admin/users/${activityUser.id}/activities`, { params: { page, limit: 20 } });
      const nextActivities = res.data.activities || res.data.data || [];
      setActivities(prev => page === 1 ? nextActivities : [...prev, ...nextActivities]);
      setActivityPagination(res.data.pagination || { currentPage: 1, totalPages: 1, totalActivities: 0, limit: 20 });
      setActivityPage(page);
    } catch { /* ignore */ }
    finally { setActivityLoading(false); }
  };

  const getRoleColor = (code: string) => {
    const c = ROLE_OPTIONS.find(r => r.code === code);
    const colorMap: Record<string, string> = {
      red: 'bg-red-100 text-red-700', blue: 'bg-blue-100 text-blue-700',
      purple: 'bg-purple-100 text-purple-700', green: 'bg-green-100 text-green-700',
      orange: 'bg-orange-100 text-orange-700', rose: 'bg-rose-100 text-rose-700',
      cyan: 'bg-cyan-100 text-cyan-700',
    };
    return c?.color ? (colorMap[c.color] || 'bg-gray-100 text-gray-600') : 'bg-gray-100 text-gray-600';
  };

  const getRoleLabel = (code: string) => ROLE_OPTIONS.find(r => r.code === code)?.label || code;

  const openRoleEditor = (u: User) => {
    if (!canManageAdminScopes) return;
    setEditingRoles(u);
    setSelectedRoles(u.admin_roles || []);
  };

  const handleSaveRoles = async () => {
    if (!editingRoles) return;
    setSavingRoles(true);
    try {
      await adminApi.updateUserAdminRoles(editingRoles.id, selectedRoles);
      setUsers(prev => prev.map(x => x.id === editingRoles.id ? { ...x, admin_roles: selectedRoles } : x));
      setEditingRoles(null);
    } catch { alert('Lỗi cập nhật vai trò'); }
    finally { setSavingRoles(false); }
  };

  const toggleRole = (code: string) => {
    setSelectedRoles(prev => {
      if (prev.includes(code)) return prev.filter(r => r !== code);
      if (code === 'super_admin') return ['super_admin'];
      return [...prev.filter(r => r !== 'super_admin'), code];
    });
  };

  return (
    <AdminLayout title="Quản lý Users" description={`${pagination.totalUsers} thành viên`}>
      {canManageAdminScopes && <DeletionReview />}
      {/* Search + Stats */}
      <div className="flex flex-col sm:flex-row gap-4 mb-6">
        <div className="relative flex-1 max-w-md">
          <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
          <input type="text" placeholder="Tìm theo tên hoặc email..."
            value={search}
            onChange={e => handleSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm
              focus:outline-none focus:ring-2 focus:ring-violet-400 focus:border-transparent" />
        </div>
        <div className="flex items-center gap-4 text-sm text-gray-500">
          <span>Tổng: <strong className="text-gray-900">{pagination.totalUsers}</strong></span>
          <span>Đang hoạt động: <strong className="text-green-600">{users.filter(u => u.is_active !== false).length}</strong></span>
          <span>VIP: <strong className="text-amber-600">{users.filter(u => u.is_vip || u.subscription_tier === 'vip' || u.subscription_tier === 'premium').length}</strong></span>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[960px]">
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-200 text-xs uppercase tracking-wider text-gray-500 font-semibold">
                <th className="px-5 py-3.5">Thành viên</th>
                <th className="px-5 py-3.5">Vai trò</th>
                <th className="px-5 py-3.5">VIP</th>
                <th className="px-5 py-3.5">Trạng thái</th>
                <th className="px-5 py-3.5">Ngày tham gia</th>
                <th className="px-5 py-3.5">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i}>
                    <td className="px-5 py-4" colSpan={6}>
                      <div className="h-6 bg-gray-100 rounded-lg animate-pulse w-1/2" />
                    </td>
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr><td className="px-5 py-12 text-center text-gray-400" colSpan={6}>Không tìm thấy thành viên</td></tr>
              ) : users.map(u => (
                <tr key={u.id} className="hover:bg-violet-50/30 transition-colors group">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 bg-gradient-to-br from-violet-500 to-fuchsia-500 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0">
                        {u.full_name?.charAt(0)?.toUpperCase() || '?'}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 text-sm truncate">{u.full_name}</p>
                        <p className="text-xs text-gray-400 truncate">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    {u.admin_roles?.length ? (
                      <div className="flex flex-wrap gap-1">
                        {u.admin_roles.map(code => (
                          <span key={code} className={`px-2 py-0.5 rounded-md text-xs font-semibold ${getRoleColor(code)}`}>
                            {getRoleLabel(code)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400 font-medium">User</span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    {(u.is_vip || u.subscription_tier === 'vip' || u.subscription_tier === 'premium') ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-amber-50 text-amber-600 border border-amber-200 rounded-lg text-xs font-bold">
                        {u.subscription_tier === 'premium' ? 'Pre' : 'VIP'}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${
                      u.is_active !== false
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                    }`}>
                      {u.is_active !== false ? 'Hoạt động' : 'Bị khóa'}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-sm text-gray-500 whitespace-nowrap">
                    {new Date(u.created_at).toLocaleDateString('vi-VN')}
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-1">
                      {canManageAdminScopes && (
                        <button onClick={() => openRoleEditor(u)} title="Sửa vai trò"
                          className="p-2 rounded-lg hover:bg-violet-100 text-gray-500 hover:text-violet-600 transition-colors">
                          <FiEdit2 size={14} />
                        </button>
                      )}
                      <button onClick={() => handleViewActivity(u)} title="Xem hoạt động"
                        className="p-2 rounded-lg hover:bg-blue-100 text-gray-500 hover:text-blue-600 transition-colors">
                        <FiActivity size={14} />
                      </button>
                      <button
                        onClick={() => void handleViewCourses(u)}
                        title="Cấp / thu hồi khóa học video"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 hover:text-teal-900 text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        <FiBookOpen size={13} />
                        Khóa học
                      </button>
                      <button onClick={() => handleViewDevices(u)} title="Quản lý thiết bị" aria-label="Quản lý thiết bị"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-cyan-100 text-cyan-700 hover:text-cyan-800 text-xs font-bold transition-colors whitespace-nowrap">
                        <FiMonitor size={14} />
                        Thiết bị
                      </button>
                      <button onClick={() => handleToggleStatus(u)} title={u.is_active !== false ? 'Khóa' : 'Mở khóa'}
                        className="p-2 rounded-lg hover:bg-amber-100 text-gray-500 hover:text-amber-600 transition-colors">
                        {u.is_active !== false ? <FiLock size={14} /> : <FiUnlock size={14} />}
                      </button>
                      <button onClick={() => handleDelete(u)} title="Xóa"
                        className="p-2 rounded-lg hover:bg-red-100 text-gray-500 hover:text-red-600 transition-colors">
                        <FiTrash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t bg-gray-50/50 flex items-center justify-between">
            <p className="text-xs text-gray-500">
              {((pagination.currentPage - 1) * pagination.limit) + 1}–{Math.min(pagination.currentPage * pagination.limit, pagination.totalUsers)} / {pagination.totalUsers}
            </p>
            <div className="flex gap-1.5">
              <button onClick={() => loadUsers(pagination.currentPage - 1)} disabled={pagination.currentPage === 1}
                className="flex items-center gap-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                <FiChevronLeft size={14} />
              </button>
              <span className="px-3 py-1.5 text-sm font-medium text-gray-700">{pagination.currentPage}/{pagination.totalPages}</span>
              <button onClick={() => loadUsers(pagination.currentPage + 1)} disabled={pagination.currentPage === pagination.totalPages}
                className="flex items-center gap-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                <FiChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Role Editor Modal */}
      {editingRoles && canManageAdminScopes && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-stretch justify-center z-50 p-3 sm:p-4 overflow-hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md h-[calc(100dvh-1.5rem)] sm:h-auto sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden self-center">
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-gray-100 shrink-0">
              <div>
                <h2 className="font-bold text-gray-900">Sửa vai trò</h2>
                <p className="text-xs text-gray-400 mt-0.5">{editingRoles.full_name}</p>
              </div>
              <button onClick={() => setEditingRoles(null)} className="p-2 hover:bg-gray-100 rounded-xl text-gray-500 transition-colors">
                <FiX size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 sm:py-5 space-y-3">
              {ROLE_OPTIONS.map(opt => (
                <label key={opt.code} className="flex items-center gap-3 p-3 rounded-xl border border-gray-200 cursor-pointer hover:bg-violet-50 transition-colors has-[:checked]:border-violet-400 has-[:checked]:bg-violet-50">
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(opt.code)}
                    onChange={() => toggleRole(opt.code)}
                    className="w-4 h-4 rounded accent-violet-600"
                  />
                  <div className="flex-1">
                    <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-semibold ${getRoleColor(opt.code)}`}>
                      {opt.label}
                    </span>
                  </div>
                </label>
              ))}
            </div>
            <div className="flex gap-3 px-5 sm:px-6 py-4 border-t border-gray-100 shrink-0 bg-white">
              <button onClick={() => setEditingRoles(null)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors">
                Hủy
              </button>
              <button onClick={handleSaveRoles} disabled={savingRoles} className="flex-1 px-4 py-2.5 bg-violet-600 rounded-xl text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50 transition-colors">
                {savingRoles ? 'Đang lưu...' : 'Lưu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {activityUser && (
        <ActivityLogModal
          user={activityUser}
          activities={activities}
          pagination={activityPagination}
          loading={activityLoading}
          onClose={() => setActivityUser(null)}
          onLoadMore={handleLoadMoreActivity}
        />
      )}

      {deviceUser && deviceData && (
        <DeviceModal
          user={deviceUser}
          data={deviceData}
          onClose={() => { setDeviceUser(null); setDeviceData(null); }}
          onRevoke={handleRevokeDevice}
          onReset={handleResetDevices}
        />
      )}

      {courseUser && (
        <CourseAccessModal
          user={courseUser}
          data={courseAccessData}
          loading={courseAccessLoading}
          onClose={() => { setCourseUser(null); setCourseAccessData(null); }}
          onRefresh={refreshCourseAccess}
        />
      )}
    </AdminLayout>
  );
}
