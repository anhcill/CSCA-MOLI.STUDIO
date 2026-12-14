'use client';

import { useEffect, useRef, useState } from 'react';
import { FiSend, FiX } from 'react-icons/fi';
import { reportCenterApi, type ReportCenterItem } from '@/lib/api/reportCenter';
import { questionReportLabel } from '@/lib/questionReports';

const templates = [
  ['💌 Thân thiện', 'Cảm ơn bạn đã góp ý', 'Moly đã nhận được góp ý của bạn. Cảm ơn bạn đã dành thời gian chia sẻ với tụi mình nhé! 💛'],
  ['🐣 Dễ thương', 'Một lời cảm ơn nhỏ từ Moly', 'Tặng bạn một chú gà con chăm học 🐣 và một lời cảm ơn thật to vì đã nhắn cho Moly. Chúc bạn học thật vui hôm nay!'],
  ['🔎 Đang kiểm tra', 'Moly đang kiểm tra góp ý của bạn', 'Tụi mình đang xem lại nội dung bạn phản ánh. Cảm ơn bạn đã chỉ ra chỗ cần kiểm tra và kiên nhẫn chờ Moly nhé! 🔎'],
  ['🌷 Trân trọng', 'Cảm ơn bạn đã dành thời gian phản hồi', 'Moly trân trọng những điều bạn chia sẻ. Góp ý của bạn giúp đội ngũ hiểu rõ hơn những khó khăn mà học viên gặp phải trong quá trình ôn thi. 🌷'],
  ['🦉 Tinh mắt', 'Cảm ơn bạn đã để ý chi tiết này', 'Cảm ơn bạn đã đọc kỹ và báo lại cho Moly. Một chi tiết nhỏ cũng có thể khiến nhiều bạn bối rối khi ôn tập. May mà có bạn nhắc tụi mình! 🦉'],
  ['💬 Hỏi thêm', 'Moly cần thêm một chút thông tin', 'Cảm ơn bạn đã báo cho Moly! Bạn có thể gửi thêm ảnh chụp hoặc mô tả cụ thể chỗ bạn thấy chưa đúng để tụi mình đối chiếu kỹ hơn được không? 💬'],
  ['✅ Đã cập nhật', 'Moly đã cập nhật nội dung bạn góp ý', 'Tụi mình đã kiểm tra và cập nhật nội dung. Bạn có thể mở lại để xem thay đổi nhé. Cảm ơn bạn đã giúp Moly chỉnh sửa kịp thời! ✨'],
  ['🍀 Chúc thi tốt', 'Cảm ơn bạn và chúc bạn thi tốt', 'Cảm ơn bạn đã đồng hành cùng Moly. Chúc bạn ôn tập thật chắc, vào phòng thi thật bình tĩnh và đạt mục tiêu CSCA của mình nhé! 🍀'],
  ['🐾 Ngắn gọn', 'Moly đã nhận được phản hồi', 'Cảm ơn bạn đã nhắn cho tụi mình. Moly đã ghi nhận rồi nhé! 🐾'],
];

export function buildThankYou(item: ReportCenterItem, index: number) {
  const [, title, text] = templates[index];
  const name = item.reporter?.name?.trim() || 'bạn';
  const context = item.source === 'question'
    ? `${item.title} · ${questionReportLabel(item.type)}`
    : `${item.title} · #${item.source_id}`;
  return {
    subject: `${title} — ${context}`.replace(/[\r\n]+/g, ' ').slice(0, 200),
    message: `Chào ${name} 👋\n\nGóp ý của bạn về ${context}\n\n${text}\n\nThân mến,\nĐội ngũ Moly CSCA`,
  };
}

export default function ReportThankYou({ item, onClose, onSent }: {
  item: ReportCenterItem;
  onClose: () => void;
  onSent: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState(() => buildThankYou(item, 0));
  const [preview, setPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function send() {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      await reportCenterApi.sendThankYou(item, draft.subject, draft.message);
      onSent();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Chưa xác nhận được việc gửi thư. Hãy kiểm tra trước khi gửi lại.');
      setSending(false);
    }
  }

  const field = 'mt-1 w-full rounded-xl border border-slate-300 bg-transparent p-3 text-sm font-normal focus:border-indigo-500 dark:border-slate-600';
  const disabled = sending || !draft.subject.trim() || !draft.message.trim() || draft.message.length > 4000;
  return (
    <dialog ref={dialog} aria-label="Thư cảm ơn" onCancel={event => { event.preventDefault(); if (!sending) onClose(); }}
      className="m-auto max-h-[90dvh] w-[min(94vw,640px)] overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-2xl backdrop:bg-slate-950/75 dark:bg-slate-900 dark:text-slate-100 sm:p-6">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">💌 {preview ? 'Xem trước thư cảm ơn' : 'Viết thư cảm ơn'}</h2>
          <p className="mt-1 break-all text-sm">Đến {item.reporter?.email}</p>
          {item.thanked_at && <p className="mt-1 text-sm text-amber-600 dark:text-amber-300">Đã gửi cảm ơn lúc {new Date(item.thanked_at).toLocaleString('vi-VN')}</p>}
        </div>
        <button aria-label="Đóng" disabled={sending} onClick={onClose} className="p-2"><FiX /></button>
      </header>
      {preview ? (
        <section className="my-5 break-words rounded-xl border border-slate-200 p-5 dark:border-slate-700">
          <h3 className="font-bold">{draft.subject}</h3>
          <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{draft.message}</p>
        </section>
      ) : (
        <div className="my-5 space-y-4 text-sm font-semibold">
          <div className="flex flex-wrap gap-2">
            {templates.map(([label], i) => (
              <button key={label} aria-pressed={index === i} onClick={() => {
                if (index === i) return;
                const original = buildThankYou(item, index);
                if ((original.message !== draft.message || original.subject !== draft.subject)
                  && !window.confirm('Thay phần bạn vừa chỉnh sửa bằng mẫu mới?')) return;
                setIndex(i);
                setDraft(buildThankYou(item, i));
              }} className={`rounded-lg px-3 py-2 text-xs ${index === i ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>{label}</button>
            ))}
          </div>
          <label className="block">Tiêu đề
            <input className={field} maxLength={200} value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} />
          </label>
          <label className="block">Nội dung
            <textarea className={field} rows={10} maxLength={4000} value={draft.message} onChange={e => setDraft({ ...draft, message: e.target.value })} />
          </label>
        </div>
      )}
      {error && <p role="alert" className="mb-3 text-sm text-rose-600 dark:text-rose-300">{error}</p>}
      <footer className="flex items-center justify-end gap-4 text-sm font-semibold">
        <button disabled={sending} onClick={() => preview ? setPreview(false) : onClose()}>{preview ? 'Chỉnh sửa' : 'Hủy'}</button>
        <button disabled={disabled} onClick={() => preview ? send() : setPreview(true)}
          className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-white disabled:opacity-50">
          <FiSend />{sending ? 'Đang gửi…' : !preview ? 'Xem trước' : item.thanked_at ? 'Gửi lại thư' : 'Gửi thư'}
        </button>
      </footer>
    </dialog>
  );
}
