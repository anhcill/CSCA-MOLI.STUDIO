'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/utils/axios';
import { CookieSettings } from './AnalyticsConsent';

type Settings = { profile_public: boolean; under16: boolean; deletion: string | null };

export default function PrivacyCenter() {
  const [info, setInfo] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/users/privacy/me', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setInfo(data); })
      .catch(() => { if (!controller.signal.aborted) setMessage('Không tải được cài đặt. Vui lòng tải lại trang.'); });
    return () => controller.abort();
  }, []);

  async function perform(task: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try { await task(); }
    catch { setMessage('Không thực hiện được. Vui lòng thử lại sau.'); }
    finally { setBusy(false); }
  }

  function changeProfile(visible: boolean, child?: true) {
    return perform(async () => {
      const { data } = await api.put('/users/privacy/profile', { visible, under16: child });
      setInfo(current => ({ ...current!, ...data }));
      setMessage('Đã lưu cài đặt hồ sơ.');
    });
  }

  function download() {
    return perform(async () => {
      const response = await api.get('/users/privacy/export', { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'moly-data.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  }

  const pending = info?.deletion === 'pending' || info?.deletion === 'reviewing';
  function changeDeletion() {
    return perform(async () => {
      if (pending) await api.delete('/users/privacy/deletion');
      else await api.post('/users/privacy/deletion', { confirm: 'DELETE' });
      setConfirm(false);
      setInfo((await api.get('/users/privacy/me')).data);
    });
  }

  return (
    <section className="space-y-4 text-sm leading-relaxed text-stone-700">
      <h3 className="font-bold uppercase tracking-wide dark:text-slate-50">Quyền riêng tư và dữ liệu</h3>
      <CookieSettings />
      {info && <fieldset disabled={busy} className="space-y-4 disabled:opacity-70">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" disabled={info.under16} checked={info.profile_public}
            onChange={e => changeProfile(e.target.checked)} /> Cho phép người khác xem trang hồ sơ và thống kê học tập
        </label>
        <p>Ẩn hồ sơ không xóa bài đăng, bình luận hoặc kết quả đã xuất hiện trên bảng xếp hạng.</p>
        {info.under16 ? <p>Đang bảo vệ hồ sơ dưới 16 tuổi. Liên hệ Moly để xác minh nếu cần thay đổi.</p> :
          <button type="button" className="font-semibold text-indigo-800 dark:text-indigo-300 underline" onClick={() => {
            if (window.confirm('Bật bảo vệ dưới 16 tuổi sẽ ẩn hồ sơ và tên, ảnh trên diễn đàn. Bạn cần liên hệ Moly để mở lại.')) changeProfile(false, true);
          }}>Tôi dưới 16 tuổi, bật bảo vệ hồ sơ</button>}
        <div className="border-t dark:border-slate-700 pt-4">
          <p>Tệp JSON gồm thông tin tài khoản, lịch sử thi, bài viết, bình luận, lựa chọn cookie gắn với tài khoản và yêu cầu xóa. Hãy giữ tệp ở nơi riêng tư.</p>
          <button type="button" className="mt-2 rounded-xl bg-stone-900 dark:bg-indigo-600 dark:hover:bg-indigo-500 px-4 py-3 font-semibold text-white" onClick={download}>Tải bản sao dữ liệu</button>
        </div>
        <div className="border-t dark:border-slate-700 pt-4">
          <p>{pending ? (info.deletion === 'reviewing' ? 'Moly đang kiểm tra yêu cầu xóa.' : 'Đã gửi yêu cầu xóa. Đang chờ xác minh.') :
            'Moly sẽ xác minh với bạn trước khi xóa. Gửi yêu cầu chưa làm mất tài khoản hoặc dữ liệu.'}</p>
          {info.deletion === 'declined' && <p>Yêu cầu trước chưa được chấp thuận. Hãy liên hệ Moly để được hỗ trợ.</p>}
          <button type="button" className="mt-2 font-bold text-red-800 dark:text-red-300 underline" onClick={() => {
            if (pending || confirm) changeDeletion();
            else setConfirm(true);
          }}>{pending ? 'Hủy yêu cầu xóa' : confirm ? 'Xác nhận gửi yêu cầu' : 'Yêu cầu xóa tài khoản và dữ liệu'}</button>
          {confirm && !pending && <button type="button" className="ml-4 underline" onClick={() => setConfirm(false)}>Quay lại</button>}
        </div>
      </fieldset>}
      <p role="status">{message}</p>
      <a href="/privacy" className="font-semibold underline">Chính sách và địa chỉ liên hệ</a>
    </section>
  );
}
