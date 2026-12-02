'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  FiAward,
  FiBookOpen,
  FiCheckCircle,
  FiClock,
  FiPackage,
  FiPlayCircle,
  FiShield,
} from 'react-icons/fi';
import coursesApi from '@/lib/api/courses';
import type { CourseDetailDto } from '@/lib/types/courses';
import { MOLY_ZALO_DISPLAY, MOLY_ZALO_URL } from '@/lib/constants/moly';
import { FEATURE_FLAGS } from '@/lib/config/features';
import { CourseOwnershipBadge } from '@/components/courses/CourseOwnershipBadge';
import { resolveCourseCoverImage } from '@/lib/coursePresentation';

const levelLabels = {
  basic: 'Cơ bản',
  intermediate: 'Trung cấp',
  advanced: 'Nâng cao',
};

type CourseWithPackages = CourseDetailDto & {
  packages?: Array<{ id: number; name: string }>;
  packageSummaries?: Array<{ id?: number; name?: string } | string>;
  packageNames?: string[];
};

function packageNames(course: CourseDetailDto): string[] {
  const source = course as CourseWithPackages;
  const names = [
    ...(source.packages ?? []).map((item) => item.name),
    ...(source.packageSummaries ?? []).map((item) => typeof item === 'string' ? item : item.name),
    ...(source.packageNames ?? []),
  ];
  return [...new Set(names.filter((name): name is string => Boolean(name?.trim())).map((name) => name.trim()))];
}

function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (!hours) return `${Math.max(1, minutes)} phút`;
  return `${hours} giờ${minutes ? ` ${minutes} phút` : ''}`;
}

function formatVnd(amount: number) {
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`;
}

function accessHeading(course: CourseDetailDto, names: string[]) {
  if (course.access.canLearn) return 'Bạn đã có quyền học';
  if (course.contentOrigin === 'csca_course') return 'Nội dung khóa học đồng bộ';
  const unpricedBlocked = course.checkoutReady === false && !course.owned;
  if (unpricedBlocked) return 'Đang cập nhật học phí';
  if (course.accessType === 'free') return 'Khóa học miễn phí';
  if (course.accessType === 'contact') return 'Liên hệ để đăng ký';
  if (course.accessType === 'private') return 'Khóa học riêng';
  return names.length ? 'Mở khóa toàn bộ khóa học' : 'Học trọn khóa';
}

function actionLabel(course: CourseDetailDto) {
  if (course.access.canLearn) return course.progress ? 'Tiếp tục học' : 'Bắt đầu học';
  if (course.contentOrigin === 'csca_course') return 'Xem khóa học';
  const blockCode = course.access.blockCode ?? course.blockCode ?? null;
  if ((course.checkoutReady === false && !course.owned) || blockCode === 'PRICE_NOT_CONFIGURED') {
    return FEATURE_FLAGS.onlineQrPayment ? 'Chưa mở bán' : `Liên hệ Zalo ${MOLY_ZALO_DISPLAY}`;
  }
  if (course.access.canEnroll) return course.accessType === 'free' ? 'Đăng ký miễn phí' : 'Đăng ký học';
  const ownershipStatus = course.access.ownershipStatus ?? course.ownershipStatus;
  if (ownershipStatus === 'verification_required') return 'Cần xác minh tài khoản';
  if (!FEATURE_FLAGS.onlineQrPayment && course.accessType !== 'free') {
    return `Liên hệ Zalo ${MOLY_ZALO_DISPLAY}`;
  }
  if (ownershipStatus === 'expired') return 'Mua lại khóa học';
  if (ownershipStatus === 'not_owned' && course.accessType !== 'free' && course.accessType !== 'contact' && course.accessType !== 'private') {
    return 'Mua khóa học';
  }
  if (course.access.reasonCode === 'AUTH_REQUIRED') return 'Đăng nhập để học';
  if (course.accessType === 'contact' || course.accessType === 'private') return 'Liên hệ tư vấn';
  return 'Xem gói mở khóa';
}

export function CourseAccessCard({ course }: { course: CourseDetailDto }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const names = packageNames(course);
  const ownershipStatus = course.access.ownershipStatus ?? course.ownershipStatus ?? null;
  const ownershipLabel = course.access.ownershipLabel ?? course.ownershipLabel ?? null;
  const blockCode = course.access.blockCode ?? course.blockCode ?? null;
  const isUnpricedBlocked = !course.access.canLearn && !course.owned
    && (course.checkoutReady === false || blockCode === 'PRICE_NOT_CONFIGURED');
  const isCscaCourse = course.contentOrigin === 'csca_course';
  const primaryOffer = [...(course.commerceOffers ?? [])]
    .filter((offer) => Number(offer.priceVnd) > 0)
    .sort((a, b) => Number(a.priceVnd) - Number(b.priceVnd))[0];
  const displayPrice = Number(primaryOffer?.priceVnd ?? course.priceVnd ?? 0);
  const originalPrice = Number(primaryOffer?.originalPriceVnd ?? course.compareAtPriceVnd ?? 0);
  const purchaseHref = primaryOffer
    ? `/thanh-toan-khoa-hoc?type=${primaryOffer.type}&productId=${primaryOffer.id}`
    : `/vip?course=${encodeURIComponent(course.slug)}`;
  const firstUnitHref = course.firstUnitHref || course.curriculum[0]?.lessons[0]?.href || null;
  const firstFreePreviewLesson = !course.access.canLearn
    ? course.curriculum.flatMap((s) => s.lessons).find((l) => l.isFreePreview)
    : undefined;

  const openFirstLesson = (lastLessonId?: number | string | null) => {
    if (isCscaCourse && firstUnitHref) {
      router.push(firstUnitHref);
      return;
    }
    const lessonId = lastLessonId ?? course.curriculum[0]?.lessons[0]?.id;
    const lessonHref = course.curriculum.flatMap((s) => s.lessons).find((l) => l.id === lessonId)?.href;
    if (lessonHref) {
      router.push(lessonHref);
      return;
    }
    if (!lessonId) {
      setError('Khóa học chưa có bài học được xuất bản. Vui lòng quay lại sau.');
      setBusy(false);
      return;
    }
    router.push(`/hoc/${course.slug}/bai-hoc/${lessonId}`);
  };

  const handleAction = async () => {
    if (course.access.canLearn) return openFirstLesson(course.progress?.lastLessonId);
    if (isCscaCourse) {
      document.getElementById('course-curriculum')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (!FEATURE_FLAGS.onlineQrPayment && !course.access.canEnroll && course.accessType !== 'free') {
      window.open(MOLY_ZALO_URL, '_blank', 'noopener,noreferrer');
      return;
    }
    if (isUnpricedBlocked) return;

    if (!course.access.canEnroll) {
      if (course.access.reasonCode === 'AUTH_REQUIRED') {
        const redirect = displayPrice > 0 && course.access.canPurchase !== false
          ? purchaseHref
          : `/khoa-hoc/${course.slug}`;
        return router.push(`/login?redirect=${encodeURIComponent(redirect)}`);
      }
      if (displayPrice > 0 && course.access.canPurchase !== false) {
        return router.push(purchaseHref);
      }
      if (course.accessType === 'contact' || course.accessType === 'private') {
        window.open(MOLY_ZALO_URL, '_blank', 'noopener,noreferrer');
        return;
      }
      return router.push(`/vip?course=${encodeURIComponent(course.slug)}`);
    }

    try {
      setBusy(true);
      setError('');
      const enrollment = await coursesApi.enroll(course.id);
      openFirstLesson(enrollment.progress?.lastLessonId);
    } catch {
      setError('Chưa thể đăng ký khóa học. Vui lòng đăng nhập hoặc thử lại sau.');
      setBusy(false);
    }
  };

  const coverUrl = resolveCourseCoverImage(
    course.thumbnailUrl,
    course.subjectCode,
    `${course.id}:${course.slug}:${course.title}`,
  );

  return (
    <aside className="overflow-hidden rounded-[1.75rem] border border-slate-200/80 bg-white shadow-[0_20px_60px_rgba(15,23,42,0.12)] dark:border-slate-800 dark:bg-[#0b1427] dark:shadow-[0_20px_60px_rgba(0,0,0,0.3)] lg:sticky lg:top-6">
      <div className="p-4 pb-0">
        <div className="relative aspect-video overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-sky-500 to-indigo-700">
          <img src={coverUrl} alt={`Ảnh bìa ${course.title}`} className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-950/20 to-slate-950/10" />
          <span className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-sky-500/95 text-2xl text-white shadow-xl ring-4 ring-white/20 backdrop-blur-sm"><FiPlayCircle /></span>
          <span className="absolute bottom-3 right-3 rounded-lg bg-slate-950/80 px-3 py-1.5 text-xs font-black text-white backdrop-blur-sm">{course.access.canLearn ? 'Vào học ngay' : firstFreePreviewLesson ? 'Có bài học thử' : 'Xem chương trình'}</span>
        </div>
      </div>
      <div className="mt-4 border-y border-slate-200 bg-slate-50/80 px-6 py-5 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-black uppercase tracking-[0.16em] text-sky-700 dark:text-sky-300">Quyền truy cập khóa học</p>
          {ownershipStatus ? (
            <CourseOwnershipBadge status={ownershipStatus} label={isCscaCourse && ownershipStatus === 'not_owned' ? 'Khóa học đồng bộ' : ownershipLabel} />
          ) : null}
        </div>
        <p className="mt-2 text-xl font-black text-slate-950 dark:text-white">{accessHeading(course, names)}</p>
        {!course.access.canLearn && displayPrice > 0 ? (
          <div className="mt-4 flex flex-wrap items-end gap-x-3 gap-y-1">
            <span className="text-3xl font-black tracking-tight text-sky-700 dark:text-sky-300">{formatVnd(displayPrice)}</span>
            {originalPrice > displayPrice ? <span className="pb-1 text-sm font-bold text-slate-400 line-through">{formatVnd(originalPrice)}</span> : null}
          </div>
        ) : null}
        {course.access.canLearn ? (
          <p className="mt-2 text-sm font-semibold text-slate-600 dark:text-slate-300">Quyền học của bạn đang hoạt động.</p>
        ) : isUnpricedBlocked ? (
          <p className="mt-2 text-sm font-semibold text-slate-600 dark:text-slate-300">Khóa học đã được đồng bộ và đang chờ cấu hình gói học phí để mở bán.</p>
        ) : names.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {names.map((name) => (
              <span key={name} className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200">
                {name}
              </span>
            ))}
          </div>
        ) : course.accessType !== 'free' ? (
          <p className="mt-2 text-sm font-semibold text-slate-600 dark:text-slate-300">
            {FEATURE_FLAGS.onlineQrPayment
              ? 'Thanh toán một lần để mở toàn bộ nội dung khóa học.'
              : `Liên hệ Zalo ${MOLY_ZALO_DISPLAY} để được tư vấn và mở quyền học toàn bộ khóa học.`}
          </p>
        ) : (
          <p className="mt-2 text-sm font-semibold text-slate-600 dark:text-slate-300">Bắt đầu học ngay hôm nay.</p>
        )}
      </div>

      <div className="p-6">
        {ownershipStatus === 'pending_sync' ? (
          <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            <p>Đang đồng bộ quyền học từ CSCA Course. Hệ thống sẽ cập nhật trong giây lát.</p>
            <button
              type="button"
              onClick={() => router.refresh()}
              className="mt-2 inline-flex items-center gap-1.5 font-black underline"
            >
              Đồng bộ lại quyền
            </button>
          </div>
        ) : null}
        {ownershipStatus === 'verification_required' ? (
          <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
            <p>Email tài khoản đang trùng trên hai hệ thống và cần xác minh liên kết an toàn trước khi đồng bộ quyền.</p>
            <Link
              href={`/sso/start?target_path=${encodeURIComponent(`/khoa-hoc/${course.slug}`)}`}
              className="mt-2 inline-flex items-center gap-1 font-black text-rose-900 underline dark:text-rose-100"
            >
              Xác minh & liên kết tài khoản CSCA-Course →
            </Link>
          </div>
        ) : null}
        {ownershipStatus === 'grant_blocked' ? (
          <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <p>Quyền truy cập khóa học hiện đang bị tạm khóa hoặc thu hồi.</p>
          </div>
        ) : null}
        {ownershipStatus === 'expired' ? (
          <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <p>Quyền truy cập khóa học trước đây của bạn đã hết hạn.</p>
          </div>
        ) : null}

        {isUnpricedBlocked && FEATURE_FLAGS.onlineQrPayment ? (
          <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            <p>Khóa học chưa cấu hình học phí trên Moly nên chưa thể thanh toán hoặc tự đăng ký.</p>
          </div>
        ) : null}

        {isCscaCourse && (course.access.canLearn || course.owned) && firstUnitHref ? (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => router.push(firstUnitHref)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 px-5 py-4 font-black text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-700"
            >
              <FiPlayCircle className="text-xl" />
              {course.progress ? 'Tiếp tục học trên Moly' : 'Vào học ngay trên Moly'}
            </button>
            <Link href="/hoc" className="inline-flex w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-black text-indigo-700 transition hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40">Khóa học của tôi →</Link>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleAction}
            disabled={busy || (ownershipStatus === 'pending_sync' && !isCscaCourse) || (ownershipStatus === 'grant_blocked' && !isCscaCourse) || (FEATURE_FLAGS.onlineQrPayment && isUnpricedBlocked && !isCscaCourse)}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-4 font-black text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 ${
              !FEATURE_FLAGS.onlineQrPayment && !course.access.canLearn && !course.access.canEnroll && course.accessType !== 'free' && !isCscaCourse
                ? 'bg-[#0068ff] shadow-[0_10px_25px_rgba(0,104,255,0.25)] hover:bg-[#0055d4]'
                : 'bg-sky-700 shadow-[0_10px_25px_rgba(3,105,161,0.22)] hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-700'
            }`}
          >
            {course.access.canLearn || course.access.canEnroll ? <FiPlayCircle className="text-xl" /> : <FiPackage className="text-xl" />}
            {busy ? 'Đang xử lý...' : actionLabel(course)}
          </button>
        )}
        {firstFreePreviewLesson ? (
          <button
            type="button"
            onClick={() => router.push(firstFreePreviewLesson.href || `/hoc/${course.slug}/bai-hoc/${firstFreePreviewLesson.id}`)}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <FiPlayCircle className="text-lg" /> Xem bài học thử miễn phí
          </button>
        ) : null}
        {isCscaCourse && !course.access.canLearn && !course.owned && ownershipStatus !== 'verification_required' && ownershipStatus !== 'pending_sync' && ownershipStatus !== 'grant_blocked' ? (
          <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
            <p>Đã học lớp Live hoặc lớp Record bên CSCA-Course?</p>
            <Link
              href={`/sso/start?target_path=${encodeURIComponent(`/khoa-hoc/${course.slug}`)}`}
              className="mt-1 inline-flex items-center gap-1 font-black text-sky-700 underline dark:text-sky-300"
            >
              {course.access.reasonCode === 'AUTH_REQUIRED'
                ? 'Đăng nhập bằng tài khoản CSCA-Course →'
                : 'Liên kết tài khoản CSCA-Course để Vào học →'}
            </Link>
          </div>
        ) : null}
        {isUnpricedBlocked ? (
          <a href={MOLY_ZALO_URL} target="_blank" rel="noreferrer" className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-slate-200 px-4 py-3 text-sm font-black text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:text-indigo-300">Liên hệ hỗ trợ qua Zalo</a>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-600 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        ) : null}

        <ul className="mt-6 space-y-3 text-sm font-semibold text-slate-600 dark:text-slate-300">
          <li className="flex items-center gap-3"><FiBookOpen className="text-lg text-indigo-600 dark:text-indigo-400" /><span><strong className="text-slate-900 dark:text-white">{course.totalSections} chương</strong> · {course.totalLessons} bài học</span></li>
          <li className="flex items-center gap-3"><FiClock className="text-lg text-indigo-600 dark:text-indigo-400" /><span>Thời lượng <strong className="text-slate-900 dark:text-white">{durationLabel(course.totalDurationSeconds)}</strong></span></li>
          <li className="flex items-center gap-3"><FiShield className="text-lg text-indigo-600 dark:text-indigo-400" /><span>Trình độ <strong className="text-slate-900 dark:text-white">{levelLabels[course.level]}</strong></span></li>
          <li className="flex items-center gap-3"><FiAward className="text-lg text-indigo-600 dark:text-indigo-400" /><span>{course.certificateEnabled ? 'Có chứng nhận hoàn thành' : 'Theo dõi tiến độ học tập'}</span></li>
        </ul>

        <div className="mt-6 rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
          <p className="flex items-center gap-2 font-black"><FiCheckCircle /> Học linh hoạt</p>
          <p className="mt-1 leading-5 text-emerald-700 dark:text-emerald-300">Tiến độ được lưu tự động trên mọi thiết bị.</p>
        </div>
      </div>
    </aside>
  );
}
