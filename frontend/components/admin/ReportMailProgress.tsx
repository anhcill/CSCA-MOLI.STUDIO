'use client';

import { useEffect, useState } from 'react';
import { FiCheck, FiCheckCircle, FiChevronDown, FiEye, FiAlertCircle } from 'react-icons/fi';
import { reportCenterApi, type ReportMailStatus, type ReportSource } from '@/lib/api/reportCenter';

function time(value?: string | null) {
  return value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa ghi nhận';
}

export default function ReportMailProgress({ source, id, sentAt, expanded }: {
  source: ReportSource; id: string | number; sentAt: string; expanded: boolean;
}) {
  const [status, setStatus] = useState<ReportMailStatus>({ sent_at: sentAt });
  const [open, setOpen] = useState(expanded);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let busy = false;
    async function sync() {
      if (!active || busy || document.hidden) return;
      busy = true;
      clearTimeout(timer);
      try {
        const result = await reportCenterApi.getMailStatus(source, id);
        if (!active) return;
        setStatus(result);
        if (result.opened_at || result.failed_at || result.unverified || result.expired) return;
      } catch {
        if (active) setStatus(previous => ({ ...previous, unavailable: true }));
      } finally {
        busy = false;
      }
      if (active) timer = setTimeout(sync, open ? 35000 : 120000);
    }
    void sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [source, id, open]);

  const failed = status.failed_at && !status.delivered_at && !status.opened_at;
  const [label, Icon, color] = status.opened_at
    ? ['Đã mở', FiEye, 'bg-violet-500/10 text-violet-800 dark:text-violet-200'] as const
    : failed ? ['Giao thất bại', FiAlertCircle, 'bg-rose-500/10 text-rose-800 dark:text-rose-200'] as const
    : status.delivered_at ? ['Đã nhận', FiCheckCircle, 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'] as const
    : ['Đã gửi', FiCheck, 'bg-sky-500/10 text-sky-800 dark:text-sky-200'] as const;

  return (
    <div className="max-w-full text-xs leading-5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className={'inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold ' + color}>
        <Icon aria-hidden />{label}<FiChevronDown aria-hidden className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="mt-2 space-y-1 border-l-2 border-slate-300 pl-2 text-left text-slate-700 dark:border-slate-600 dark:text-slate-200">
          <p className="font-bold">Thư gần nhất · Giờ VN</p>
          <p>Đã gửi · {time(status.sent_at)}</p>
          <p>{failed ? 'Giao thất bại' : 'Đã nhận'} · {time(failed ? status.failed_at : status.delivered_at)}</p>
          {!failed && <p>Đã mở · {time(status.opened_at)}</p>}
          {status.unavailable ? <p>Chưa cập nhật được từ Brevo.</p>
            : status.expired ? <p>Đã hết thời gian tra cứu. Chỉ hiển thị dữ liệu đã lưu.</p>
            : status.unverified ? <p>Chưa đối chiếu được mã thư cũ.</p>
            : status.checked_at && <p>Cập nhật lúc {time(status.checked_at)}</p>}
          {!failed && <p className="max-w-sm text-[11px] leading-4 text-slate-600 dark:text-slate-300">
            Đã nhận nghĩa là máy chủ thư đã nhận. Tín hiệu mở có thể bị chặn hoặc do ứng dụng tải ảnh tự động.
          </p>}
        </div>
      )}
    </div>
  );
}
