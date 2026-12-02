'use client';

import Link from 'next/link';
import { FEATURE_FLAGS } from '@/lib/config/features';

export default function UpgradeNavigation({ section }: { section: string }) {
  const sections = [
    { id: 'practice', label: 'Gói luyện tập', description: 'Các gói nâng cấp hiện có' },
    { id: 'video', label: 'Gói video', description: 'Học các khóa video theo gói' },
    { id: 'combo', label: 'Gói + video', description: 'Kết hợp luyện tập và khóa video' },
  ];
  return <nav aria-label="Chọn loại gói nâng cấp" className="mb-10">
    <div className="grid gap-3 sm:grid-cols-3">
      {sections.map(item => <Link key={item.id} href={`/vip?section=${item.id}`} aria-current={section === item.id ? 'page' : undefined}
        className={`rounded-2xl border p-4 transition ${
          section === item.id
            ? 'border-teal-600 bg-teal-600 text-white shadow-md shadow-teal-600/20 dark:border-teal-400 dark:bg-teal-500 dark:text-slate-950'
            : 'border-slate-200 bg-white text-slate-900 hover:border-teal-500 dark:border-slate-800 dark:bg-[#11192c] dark:text-slate-100 dark:hover:border-teal-400/60'
        }`}>
        <span className="block text-base font-black">{item.label}</span>
        <span className={`mt-1 block text-sm ${section === item.id ? 'text-teal-50 dark:text-slate-900/80' : 'text-slate-500 dark:text-slate-400'}`}>{item.description}</span>
      </Link>)}
    </div>
    <div className="mt-4 text-right">
      <Link href="/tai-khoan/goi-video" className="text-sm font-bold text-teal-700 underline underline-offset-4 hover:text-teal-600 dark:text-teal-300 dark:hover:text-teal-200">
        {FEATURE_FLAGS.onlineQrPayment ? 'Gói video đã mua & lịch sử thanh toán' : 'Quyền khóa học video của tôi'}
      </Link>
    </div>
  </nav>;
}
