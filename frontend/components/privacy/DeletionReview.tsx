'use client';

import { useState } from 'react';
import api from '@/lib/utils/axios';

type Entry = { id: string; user_id: string; status: string; created_at: string };

export default function DeletionReview() {
  const [rows, setRows] = useState<Entry[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function refresh(id?: string, status?: string) {
    setBusy(true);
    setError(false);
    try {
      if (id) await api.patch('/users/privacy/review/' + id, { status });
      setRows((await api.get('/users/privacy/review')).data);
    } catch { setRows(undefined); setError(true); }
    finally { setBusy(false); }
  }
  return (
    <details className="mb-5 rounded-xl border bg-white p-4 text-sm text-slate-800" onToggle={e => {
      if (e.currentTarget.open) refresh();
    }}>
      <summary className="cursor-pointer font-semibold">Yêu cầu xóa dữ liệu</summary>
      <p className="my-3">Xác minh chủ tài khoản và kiểm tra nghĩa vụ lưu trữ trước khi xử lý. Các nút này chỉ cập nhật trạng thái.</p>
      {error && <p role="alert">Không thể cập nhật. Hãy mở lại danh sách.</p>}
      {rows?.length === 0 && <p>Không có yêu cầu đang chờ.</p>}
      {rows?.map(row => (
        <div key={row.id} className="flex flex-wrap items-center gap-4 border-t py-3">
          <span>Tài khoản #{row.user_id} · {new Date(row.created_at).toLocaleString('vi-VN')}</span>
          {row.status === 'pending' ? <button disabled={busy} onClick={() => refresh(row.id, 'reviewing')} className="font-bold underline">Nhận xác minh</button> : 'Đang xác minh'}
          <button disabled={busy} className="text-red-800 dark:text-red-300 underline" onClick={() => {
            if (window.confirm('Từ chối yêu cầu sau khi đã thông báo cho chủ tài khoản?')) refresh(row.id, 'declined');
          }}>Từ chối</button>
        </div>
      ))}
    </details>
  );
}
