'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FiArrowLeft, FiCheck, FiCopy, FiMessageCircle, FiPhone, FiShield } from 'react-icons/fi';
import { MOLY_PHONE_TEL, MOLY_ZALO_DISPLAY, MOLY_ZALO_URL } from '@/lib/constants/moly';

interface ZaloConsultCardProps {
  title?: string;
  description?: string;
  itemLabel?: string | null;
  backHref?: string;
  backLabel?: string;
}

export default function ZaloConsultCard({
  title = 'Đăng ký & tư vấn lộ trình qua Zalo',
  description = 'Đội ngũ MOLY hỗ trợ tư vấn chọn gói luyện đề và khóa học video phù hợp trực tiếp qua Zalo, đồng thời kích hoạt quyền học nhanh vào tài khoản của bạn.',
  itemLabel,
  backHref = '/vip',
  backLabel = 'Quay lại xem các gói học',
}: ZaloConsultCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyPhone = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText('0812352005').then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#11192c] sm:p-8">
      <div className="mb-5 flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0068ff]/10 text-[#0068ff] dark:bg-[#0068ff]/20 dark:text-sky-300">
          <FiMessageCircle size={24} />
        </div>
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-extrabold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
            Hỗ trợ đăng ký trực tiếp 1-1
          </span>
          <h2 className="mt-1 text-xl font-black text-slate-900 dark:text-white sm:text-2xl">
            {title}
          </h2>
        </div>
      </div>

      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {description}
      </p>

      {itemLabel ? (
        <div className="mt-4 rounded-2xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 dark:border-sky-500/30 dark:bg-sky-500/10">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
            Nội dung bạn đang quan tâm
          </p>
          <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">{itemLabel}</p>
        </div>
      ) : null}

      <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Zalo hỗ trợ chính thức của MOLY</p>
            <p className="mt-0.5 text-xl font-black tracking-wide text-slate-950 dark:text-white">
              {MOLY_ZALO_DISPLAY}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyPhone}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:border-sky-300 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copied ? <FiCheck size={14} className="text-emerald-500" /> : <FiCopy size={14} />}
            <span>{copied ? 'Đã sao chép' : 'Chép số'}</span>
          </button>
        </div>
        <ul className="mt-3 space-y-1.5 border-t border-slate-200/80 pt-3 text-xs font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300">
          <li className="flex items-start gap-2">
            <FiShield className="mt-0.5 shrink-0 text-emerald-500" size={14} />
            <span>Nhắn tin kèm email/tên đăng nhập trên MOLY để được tư vấn gói phù hợp và mở quyền học nhanh chóng.</span>
          </li>
        </ul>
      </div>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
        <a
          href={MOLY_ZALO_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#0068ff] px-5 py-3.5 text-sm font-black text-white shadow-md shadow-[#0068ff]/20 transition hover:bg-[#0055d4] active:scale-[0.99]"
        >
          <FiMessageCircle size={17} />
          <span>Nhắn Zalo {MOLY_ZALO_DISPLAY}</span>
        </a>
        <a
          href={MOLY_PHONE_TEL}
          className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <FiPhone size={15} />
          <span>Gọi hỗ trợ</span>
        </a>
      </div>

      <div className="mt-5 text-center">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
        >
          <FiArrowLeft size={14} />
          <span>{backLabel}</span>
        </Link>
      </div>
    </div>
  );
}
