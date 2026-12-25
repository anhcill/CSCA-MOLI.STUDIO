'use client';

import { useEffect, useState } from 'react';
import { FiClock, FiSearch, FiShield, FiUnlock } from 'react-icons/fi';
import { riskCenterApi, type PracticeBan } from '@/lib/api/riskCenter';

function remaining(ms: number) {
  const total = Math.ceil(ms / 60000);
  const days = Math.floor(total / 1440);
  const hours = Math.floor(total / 60) % 24;
  return [days && `${days} ngày`, hours && `${hours} giờ`, `${total % 60} phút`].filter(Boolean).join(' ');
}

const date = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
});

export default function PracticeBans({ canManage, refresh }: { canManage: boolean; refresh: number }) {
  const [rows, setRows] = useState<PracticeBan[] | null>(null);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(Date.now);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    riskCenterApi.getPracticeBans().then(data => {
      if (!current) return;
      const time = data.length ? Date.parse(data[0].server_time) : Date.now();
      setOffset(time - Date.now());
      setNow(time);
      setRows(data);
      setError('');
    }).catch(() => {
      if (current) setError('Không tải được danh sách. Hãy bấm Làm mới để thử lại.');
    });
    return () => { current = false; };
  }, [refresh, reload]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() + offset), 10000);
    return () => window.clearInterval(timer);
  }, [offset]);

  const active = (rows || []).filter(b => Date.parse(b.expires_at) > now);
  const search = query.trim().toLowerCase();
  const visible = active.filter(b => `#${b.user_id} ${b.full_name} ${b.email}`.toLowerCase().includes(search));

  async function lift(ban: PracticeBan) {
    if (busy || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      await riskCenterApi.liftPracticeBan(ban, reason.trim());
      setRows(list => list?.filter(b => b.trigger_attempt_id !== ban.trigger_attempt_id) ?? null);
      setSelected('');
      setNotice(`Đã gỡ cấm luyện tập cho ${ban.full_name} (#${ban.user_id}).`);
      setReload(n => n + 1);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(message || 'Chưa gỡ được lệnh cấm. Hãy làm mới danh sách và thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="p-4 sm:p-5 text-sm text-slate-800 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold">Cấm mở đề luyện tập mới {rows && `(${active.length})`}</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tự gỡ sau 7 ngày. Thời gian hiển thị theo giờ Việt Nam.</p>
        </div>
        <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700">
          <FiSearch className="text-slate-400" />
          <input aria-label="Tìm người bị cấm" placeholder="Tìm tên, email hoặc ID" value={query}
            onChange={e => setQuery(e.target.value)} className="bg-transparent text-xs outline-none" />
        </label>
      </div>
      {error && <p role="alert" className="mt-4 text-rose-600 dark:text-rose-400">{error}</p>}
      {notice && <p role="status" className="mt-4 text-emerald-700 dark:text-emerald-400">{notice}</p>}
      {!error && !rows && <p className="py-8 text-center">Đang tải danh sách…</p>}
      {!error && rows && !visible.length && (
        <div className="py-10 text-center text-slate-500 dark:text-slate-400">
          <FiShield className="mx-auto mb-3" size={24} />
          {active.length ? 'Không tìm thấy tài khoản phù hợp.' : 'Hiện không có tài khoản bị cấm luyện tập.'}
        </div>
      )}
      {visible.map(b => (
        <article key={b.trigger_attempt_id} className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-700">
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.4fr_1fr_auto]">
            <div className="min-w-0 break-words">
              <p className="font-bold">{b.full_name} <span className="text-xs font-normal text-slate-500">#{b.user_id}</span></p>
              <p className="mt-1 break-all text-xs text-slate-500 dark:text-slate-400">{b.email}</p>
            </div>
            <div>
              <p>Nộp {b.exam_ids.length} đề khác nhau trong 10 phút, mỗi lượt tối đa 2 giây.</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Mã đề {b.exam_ids.join(', ')} · Lượt #{b.trigger_attempt_id}</p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 font-bold tabular-nums text-orange-700 dark:text-orange-300">
                <FiClock /> Còn {remaining(Date.parse(b.expires_at) - now)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Từ {date.format(new Date(b.started_at))}<br />Đến {date.format(new Date(b.expires_at))}</p>
            </div>
            {canManage && (
              <button type="button" disabled={busy} onClick={() => { setSelected(b.trigger_attempt_id); setReason(''); setNotice(''); }}
                className="inline-flex w-fit items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">
                <FiUnlock /> Gỡ cấm
              </button>
            )}
          </div>
          {canManage && selected === b.trigger_attempt_id && (
            <form onSubmit={event => { event.preventDefault(); void lift(b); }}
              className="mt-4 rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
              <label className="block text-sm font-semibold">Cho phép {b.full_name} (#{b.user_id}) mở đề luyện tập ngay?
                <input required autoFocus maxLength={500} value={reason} disabled={busy} onChange={event => setReason(event.target.value)}
                  className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal dark:border-slate-600 dark:bg-slate-900"
                  placeholder="Nhập lý do gỡ cấm để lưu vào nhật ký" />
              </label>
              <div className="mt-3 flex gap-3 text-xs font-bold">
                <button type="submit" disabled={busy || !reason.trim()} className="rounded-lg bg-violet-600 px-3 py-2 text-white disabled:opacity-50">
                  {busy ? 'Đang gỡ…' : 'Xác nhận gỡ cấm'}
                </button>
                <button type="button" disabled={busy} onClick={() => setSelected('')}>Hủy</button>
              </div>
            </form>
          )}
        </article>
      ))}
    </section>
  );
}
