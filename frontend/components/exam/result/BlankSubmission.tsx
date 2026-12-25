import Link from 'next/link';
import { FiRotateCcw } from 'react-icons/fi';

export default function BlankSubmission({ examId, title }: { examId: number; title: string }) {
  return (
    <main className="grid min-h-[75vh] place-items-center px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">{title}</p>
        <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">Bài nộp chưa có câu trả lời</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
          Hệ thống đã lưu điểm. Vì bạn nộp ngay sau khi mở đề và chưa trả lời câu nào, lượt này không có phần xem đáp án.
        </p>
        <Link href={`/exam/${examId}`} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white hover:bg-violet-700">
          <FiRotateCcw /> Làm lại đề
        </Link>
      </section>
    </main>
  );
}
