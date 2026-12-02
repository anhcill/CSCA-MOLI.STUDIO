"use client";

import React, { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import UpgradeNavigation from '@/components/video-commerce/UpgradeNavigation';
import VideoCatalog from '@/components/video-commerce/VideoCatalog';
import { useAuthStore } from '@/lib/store/authStore';
import { canAccessSubject, getVipDisplay, type TierLevel } from '@/lib/utils/permissions';
import { FaCheckCircle, FaStar, FaCrown, FaVideo } from 'react-icons/fa';
import { FiArrowLeft, FiLoader, FiTag, FiX, FiAlertCircle, FiCheck, FiMessageCircle } from 'react-icons/fi';
import axios from '@/lib/utils/axios';
import { FEATURE_FLAGS } from '@/lib/config/features';
import { MOLY_ZALO_DISPLAY, MOLY_ZALO_URL } from '@/lib/constants/moly';


interface VipPackage {
  id: number;
  name: string;
  tier: string;
  duration_days: number;
  price: number;
  original_price?: number | null;
  price_note?: string | null;
  original_price_note?: string | null;
  subject_prices?: Record<string, number> | null;
  subject_original_prices?: Record<string, number> | null;
  allowed_subjects?: string[];
  requires_subject_choice?: boolean;
  description: string;
  features: string[];
  is_active: boolean;
  // Extra fields returned by the API
  highlight?: string;
  badge?: string;
  badge_color?: string;
}

interface CouponResult {
  code: string;
  discount_type: string;
  discount_value: number;
  discount_amount: number;
  original_amount: number;
  final_amount: number;
  package_name: string;
  valid_until: string | null;
}

interface Discount {
  code: string;
  discount_amount: number;
  original_amount: number;
  final_amount: number;
  package_id: number;
  subject_code?: string | null;
}

type ComparisonValue = boolean | string;

function ComparisonCell({ value, tier }: { value: ComparisonValue; tier: 'free' | 'vip' | 'pre' }) {
  if (typeof value === 'boolean') {
    return value
      ? <span className="font-bold text-emerald-500 dark:text-emerald-400">✓</span>
      : <span className="font-bold text-slate-300 dark:text-slate-600">—</span>;
  }

  const color = tier === 'free'
    ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
    : tier === 'vip'
      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
      : 'bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-200';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-black leading-tight ${color}`}>{value}</span>;
}

function deriveColor(pkg: VipPackage) {
  const name = pkg.name.toLowerCase();
  if (name.includes('mini')) {
    return { gradient: 'from-slate-600 to-slate-800', border: 'border-slate-200 dark:border-slate-700/80', tag: 'bg-slate-600 text-white', icon: 'text-slate-500 dark:text-slate-400', headerBg: 'bg-gradient-to-r from-slate-600 to-slate-800' };
  }
  if (name.includes('tự nhiên')) {
    return { gradient: 'from-sky-600 to-emerald-600', border: 'border-sky-200 dark:border-sky-500/35', tag: 'bg-sky-600 text-white', icon: 'text-sky-500 dark:text-sky-400', headerBg: 'bg-gradient-to-r from-sky-600 to-emerald-600' };
  }
  if (name.includes('xã hội')) {
    return { gradient: 'from-rose-500 to-orange-500', border: 'border-rose-200 dark:border-rose-500/35', tag: 'bg-rose-600 text-white', icon: 'text-rose-500 dark:text-rose-400', headerBg: 'bg-gradient-to-r from-rose-500 to-orange-500' };
  }
  if (name.includes('premium')) {
    return { gradient: 'from-teal-600 to-emerald-600', border: 'border-teal-200 dark:border-teal-500/40', tag: 'bg-teal-700 text-white', icon: 'text-teal-600 dark:text-teal-400', headerBg: 'bg-gradient-to-r from-teal-600 to-emerald-600' };
  }
  const isPre = isPrePackage(pkg);
  if (isPre) {
    return pkg.duration_days >= 300
      ? { gradient: 'from-amber-600 to-red-600', border: 'border-amber-200 dark:border-amber-500/40', tag: 'bg-amber-600 text-white', icon: 'text-amber-500 dark:text-amber-400', headerBg: 'bg-gradient-to-r from-amber-600 to-red-600' }
      : { gradient: 'from-amber-500 to-orange-600', border: 'border-amber-200 dark:border-amber-500/35', tag: 'bg-amber-100 text-amber-700', icon: 'text-amber-500 dark:text-amber-400', headerBg: 'bg-gradient-to-r from-amber-500 to-orange-600' };
  }
  if (isFreePackage(pkg)) {
    return pkg.duration_days >= 300
      ? { gradient: 'from-gray-500 to-slate-600', border: 'border-gray-200 dark:border-slate-700', tag: 'bg-gray-500 text-white', icon: 'text-gray-500 dark:text-slate-400', headerBg: 'bg-gradient-to-r from-gray-500 to-slate-600' }
      : { gradient: 'from-gray-400 to-slate-500', border: 'border-gray-200 dark:border-slate-700', tag: 'bg-gray-100 text-gray-700', icon: 'text-gray-400 dark:text-slate-400', headerBg: 'bg-gradient-to-r from-gray-400 to-slate-500' };
  }
  return pkg.duration_days >= 300
    ? { gradient: 'from-indigo-600 to-purple-700', border: 'border-indigo-200 dark:border-indigo-500/35', tag: 'bg-indigo-600 text-white', icon: 'text-indigo-500 dark:text-indigo-400', headerBg: 'bg-gradient-to-r from-indigo-600 to-purple-700' }
    : { gradient: 'from-indigo-500 to-purple-600', border: 'border-indigo-200 dark:border-indigo-500/35', tag: 'bg-indigo-100 text-indigo-700', icon: 'text-indigo-500 dark:text-indigo-400', headerBg: 'bg-gradient-to-r from-indigo-500 to-purple-600' };
}

function isFreePackage(pkg: VipPackage) {
  return pkg.tier === 'free' || /free|miễn phí/i.test(pkg.name) || pkg.price === 0;
}

function isPrePackage(pkg: VipPackage) {
  return pkg.tier === 'premium' || pkg.tier === 'pre' || /pre|premium/i.test(pkg.name);
}

function getPackageTier(pkg: VipPackage): TierLevel {
  if (isFreePackage(pkg)) return 'basic';
  if (isPrePackage(pkg)) return 'premium';
  return 'vip';
}

const SUBJECT_OPTIONS: Record<string, { label: string; short: string }> = {
  MATH: { label: 'Toán', short: 'Toán' },
  PHYSICS: { label: 'Vật lý', short: 'Lý' },
  CHEMISTRY: { label: 'Hóa học', short: 'Hóa' },
  CHINESE_SOC: { label: 'Tiếng Trung Xã hội', short: 'TTXH' },
  CHINESE_SCI: { label: 'Tiếng Trung Tự nhiên', short: 'TTTN' },
};

function normalizeSubjectCode(value?: string | null) {
  return String(value || '').trim().toUpperCase();
}

function getPackageSubjects(pkg: VipPackage) {
  return Array.isArray(pkg.allowed_subjects)
    ? pkg.allowed_subjects.map(normalizeSubjectCode).filter(Boolean)
    : [];
}

function packageRequiresSubjectChoice(pkg: VipPackage) {
  return !!pkg.requires_subject_choice && getPackageSubjects(pkg).filter(subject => subject !== '*').length > 0;
}

function getSubjectPrice(pkg: VipPackage, subjectCode?: string | null) {
  const code = normalizeSubjectCode(subjectCode);
  const subjectPrice = code ? Number(pkg.subject_prices?.[code]) : 0;
  return Number.isFinite(subjectPrice) && subjectPrice > 0 ? subjectPrice : Number(pkg.price || 0);
}

function getSubjectOriginalPrice(pkg: VipPackage, subjectCode?: string | null) {
  const code = normalizeSubjectCode(subjectCode);
  const subjectOriginal = code ? Number(pkg.subject_original_prices?.[code]) : 0;
  if (Number.isFinite(subjectOriginal) && subjectOriginal > 0) return subjectOriginal;
  return Number(pkg.original_price) || 0;
}

function getPositivePriceValues(map?: Record<string, number> | null) {
  return Object.values(map || {})
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value > 0);
}

function getPackageStartingPrice(pkg: VipPackage) {
  const subjectPrices = getPositivePriceValues(pkg.subject_prices);
  if (pkg.requires_subject_choice && subjectPrices.length > 0) {
    return Math.min(...subjectPrices);
  }
  return Number(pkg.price) || 0;
}

function getPackageStartingOriginalPrice(pkg: VipPackage) {
  const subjectOriginalPrices = getPositivePriceValues(pkg.subject_original_prices);
  if (pkg.requires_subject_choice && subjectOriginalPrices.length > 0) {
    return Math.min(...subjectOriginalPrices);
  }
  return Number(pkg.original_price) || 0;
}

function getDefaultSubjectCode(pkg: VipPackage, user: any) {
  const subjects = getPackageSubjects(pkg).filter(subject => subject !== '*');
  if (subjects.length === 0) return '';
  const byPrice = [...subjects].sort((a, b) => getSubjectPrice(pkg, a) - getSubjectPrice(pkg, b));
  return byPrice.find(subject => !user || !canAccessSubject(user, subject)) || byPrice[0] || '';
}

function isPackageCovered(pkg: VipPackage, user: any) {
  const userTier = getVipDisplay(user).tier;
  const packageTier = getPackageTier(pkg);
  if (packageTier === 'basic') return false;
  if (userTier === 'premium') return true;
  if (packageTier === 'premium') return false;
  const subjects = getPackageSubjects(pkg).filter(subject => subject !== '*');
  return subjects.length > 0 && subjects.every(subject => canAccessSubject(user, subject));
}

function getPackageDisplayName(pkg: VipPackage) {
  if (isFreePackage(pkg)) return 'Gói Miễn phí';
  return pkg.name;
}

function getPackageDescription(pkg: VipPackage) {
  if (pkg.description) return pkg.description;
  if (isFreePackage(pkg)) return 'Truy cập đề thi cơ bản miễn phí';
  if (isPrePackage(pkg)) return 'Bao gồm đề VIP, video giải đề và hỗ trợ cố vấn 1-1';
  return 'Đề thi cao cấp, AI phân tích kết quả và lịch sử thi chi tiết';
}

export default function VipPricingPage() {
  return <Suspense fallback={<p className="p-8">Đang tải gói nâng cấp...</p>}><UpgradePage /></Suspense>;
}

function UpgradePage() {
  const params = useSearchParams();
  const requestedSection = params.get('section');
  const section = requestedSection === 'video' || requestedSection === 'combo' ? requestedSection : 'practice';
  if (section !== 'practice') return <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50 to-purple-50 px-4 pb-16 pt-24 dark:from-[#070b14] dark:via-[#0b1224] dark:to-[#0f172a] sm:px-6 lg:px-8">
    <div className="mx-auto max-w-7xl">
      <h1 className="mb-6 text-3xl font-black text-slate-900 dark:text-white sm:text-4xl">Nâng cấp tài khoản</h1>
      <UpgradeNavigation section={section} />
      <VideoCatalog key={section} embedded productType={section} />
    </div>
  </div>;
  return <LegacyVipPricingPage />;
}

function LegacyVipPricingPage() {
  const router = useRouter();
  const { isAuthenticated, user } = useAuthStore();
  const [packages, setPackages] = useState<VipPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [selectedPkg, setSelectedPkg] = useState<VipPackage | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponResult, setCouponResult] = useState<CouponResult | null>(null);
  const [appliedDiscount, setAppliedDiscount] = useState<Discount | null>(null);
  const [comparisonFeatures, setComparisonFeatures] = useState<any[]>([]);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    axios.get('/vip/packages')
      .then(res => setPackages(res.data.data || []))
      .catch(() => setPackages([]))
      .finally(() => setLoading(false));

    axios.get('/vip/comparison')
      .then(res => setComparisonFeatures(res.data.data || []))
      .catch(() => setComparisonFeatures([]));
  }, []);

  const handleCheckout = (pkg: VipPackage, selectedSubjectCode?: string | null) => {
    if (!FEATURE_FLAGS.onlineQrPayment) {
      window.open(MOLY_ZALO_URL, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!isAuthenticated) {
      router.push('/login?redirect=/vip');
      return;
    }
    if (user && isPackageCovered(pkg, user)) {
      return;
    }
    const normalizedSubject = normalizeSubjectCode(selectedSubjectCode);
    const params = new URLSearchParams({ package_id: String(pkg.id) });
    if (packageRequiresSubjectChoice(pkg) && normalizedSubject) {
      params.set('selected_subject_code', normalizedSubject);
    }
    const discountMatchesSelection = appliedDiscount
      && appliedDiscount.package_id === pkg.id
      && (!packageRequiresSubjectChoice(pkg) || !appliedDiscount.subject_code || appliedDiscount.subject_code === normalizedSubject);
    if (discountMatchesSelection) {
      params.set('coupon', appliedDiscount.code);
    }
    router.push(`/checkout?${params.toString()}`);
  };

  const handleApplyCoupon = async (pkg?: VipPackage, codeOverride?: string, selectedSubjectCode?: string | null) => {
    const targetPkg = pkg || selectedPkg;
    const code = String(codeOverride ?? couponInput).trim().toUpperCase();
    if (!code) {
      setCouponError('Vui lòng nhập mã giảm giá');
      return false;
    }
    if (!targetPkg) {
      setCouponError('Vui lòng chọn một gói trước');
      return false;
    }
    setCouponLoading(true);
    setCouponError('');
    try {
      const normalizedSubject = normalizeSubjectCode(selectedSubjectCode);
      const subjectQuery = packageRequiresSubjectChoice(targetPkg) && normalizedSubject
        ? `&selected_subject_code=${encodeURIComponent(normalizedSubject)}`
        : '';
      const res = await axios.get(`/coupons/validate?code=${encodeURIComponent(code)}&package_id=${targetPkg.id}${subjectQuery}`);
      if (res.data.success) {
        const data = res.data.data;
        const d: Discount = {
          code: data.code,
          discount_amount: data.discount_amount,
          original_amount: data.original_amount,
          final_amount: data.final_amount,
          package_id: targetPkg.id,
          subject_code: normalizedSubject || null,
        };
        setAppliedDiscount(d);
        setCouponResult(data);
        setCouponInput(code);
        return true;
      }
      return false;
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Mã giảm giá không hợp lệ';
      setCouponError(msg);
      setCouponResult(null);
      setAppliedDiscount(null);
      return false;
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setCouponInput('');
    setCouponResult(null);
    setAppliedDiscount(null);
    setCouponError('');
  };

  const paidPkgs = [...packages.filter(p => !isFreePackage(p))]
    .sort((a, b) => getPackageStartingPrice(a) - getPackageStartingPrice(b));

  const { isVip, tier: userTier } = mounted && user ? getVipDisplay(user) : { isVip: false, tier: 'basic' as const };

  const handleBack = () => {
    router.replace('/');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50 to-purple-50 py-16 px-4 pt-24 dark:from-[#070b14] dark:via-[#0b1224] dark:to-[#0f172a] sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <button
          type="button"
          onClick={handleBack}
          className="mb-8 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 shadow-sm transition hover:border-violet-200 hover:text-violet-700 dark:border-slate-800 dark:bg-[#11192c] dark:text-slate-200 dark:hover:border-sky-400/50 dark:hover:text-white"
        >
          <FiArrowLeft size={16} />
          Quay về
        </button>

        <UpgradeNavigation section="practice" />
        {/* Header */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 px-5 py-2 bg-amber-100 border border-amber-200 rounded-full text-amber-800 text-sm font-bold mb-4 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200">
            <FaCrown className="text-amber-500 dark:text-amber-300" size={14} />
            CSCA PRO
          </div>
          <h1 className="text-4xl sm:text-5xl font-black text-slate-900 dark:text-white mb-4">
            Nâng cấp tài khoản
            <span className="bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent dark:from-sky-400 dark:to-violet-400"> PRO</span>
          </h1>
          <p className="text-lg sm:text-xl text-slate-500 dark:text-slate-300 max-w-2xl mx-auto">
            Mở khoá đề thi cao cấp, phân tích bài thi bằng AI, video giải đề chi tiết và hỏi đáp 1-1 với giảng viên
          </p>
          {isVip && (
            <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-amber-100 border border-amber-200 rounded-full text-sm text-amber-800 font-semibold dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200">
              <FaCrown className="text-amber-500 dark:text-amber-300" size={14} />
              Bạn đang là {userTier === 'premium' ? 'thành viên Pre' : userTier === 'vip' ? 'thành viên VIP' : 'thành viên PRO'} — cảm ơn bạn đã tin tưởng CSCA!
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex justify-center items-center py-24">
            <FiLoader size={40} className="animate-spin text-indigo-600" />
          </div>
        ) : packages.length === 0 ? (
          <div className="text-center py-24 text-gray-400">
            <FaCrown size={40} className="mx-auto mb-4 opacity-30" />
            <p>Chưa có gói VIP nào được cấu hình. Admin vui lòng thêm gói trong bảng điều khiển.</p>
          </div>
        ) : (
          <>
            {/* ── Coupon input (hidden while online QR payment is disabled) ── */}
            {FEATURE_FLAGS.onlineQrPayment ? (
            <div className="max-w-xl mx-auto mb-10">
              <div className="bg-gradient-to-r from-violet-50 to-indigo-50 border border-violet-200 rounded-2xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <FiTag size={16} className="text-violet-600" />
                  <span className="text-sm font-bold text-violet-700">Bạn có mã giảm giá?</span>
                </div>
                {appliedDiscount ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-200 rounded-xl">
                      <FiCheck size={16} className="text-emerald-600 shrink-0" />
                      <span className="text-sm font-bold text-emerald-700">
                        Giảm {appliedDiscount.discount_amount.toLocaleString('vi-VN')}đ
                      </span>
                      <span className="text-xs text-emerald-600 font-mono">{appliedDiscount.code}</span>
                    </div>
                    <button onClick={handleRemoveCoupon}
                      className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700 font-semibold">
                      <FiX size={12} /> Gỡ bỏ
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(''); }}
                      onKeyDown={e => e.key === 'Enter' && handleApplyCoupon()}
                      placeholder="Nhập mã giảm giá (VD: SUMMER25)"
                      className="flex-1 px-4 py-2.5 border border-violet-200 rounded-xl text-sm font-mono uppercase tracking-wider focus:ring-2 focus:ring-violet-500 outline-none bg-white" />
                    <button
                      onClick={() => handleApplyCoupon()}
                      disabled={couponLoading || !couponInput.trim()}
                      className="px-5 py-2.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-colors">
                      {couponLoading ? <FiLoader size={15} className="animate-spin" /> : 'Áp dụng'}
                    </button>
                  </div>
                )}
                {couponError && (
                  <div className="mt-2 flex items-center gap-1.5 text-red-600 text-xs font-medium">
                    <FiAlertCircle size={13} />
                    {couponError}
                  </div>
                )}
                {couponResult && !appliedDiscount && (
                  <div className="mt-2 flex items-center gap-1.5 text-emerald-600 text-xs font-medium">
                    <FiCheck size={13} />
                    Mã hợp lệ! Giảm {couponResult.discount_amount.toLocaleString('vi-VN')}đ — bấm "Nâng cấp ngay" để thanh toán với giá {couponResult.final_amount?.toLocaleString('vi-VN')}đ
                  </div>
                )}
              </div>
            </div>
            ) : (
              <div className="max-w-2xl mx-auto mb-10 rounded-2xl border border-sky-200 bg-white/95 p-5 shadow-sm dark:border-sky-500/30 dark:bg-slate-900">
                <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0068ff]/10 text-[#0068ff] dark:bg-[#0068ff]/20 dark:text-sky-300">
                      <FiMessageCircle size={20} />
                    </div>
                    <div>
                      <p className="text-sm font-black text-slate-900 dark:text-white">
                        Hỗ trợ tư vấn & đăng ký lộ trình qua Zalo {MOLY_ZALO_DISPLAY}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                        Chọn gói bạn quan tâm rồi nhắn Zalo kèm email tài khoản MOLY để đội ngũ tư vấn và kích hoạt nhanh cho bạn nhé.
                      </p>
                    </div>
                  </div>
                  <a
                    href={MOLY_ZALO_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#0068ff] px-4 py-2.5 text-xs font-black text-white shadow-sm transition hover:bg-[#0055d4]"
                  >
                    <FiMessageCircle size={15} />
                    <span>Nhắn Zalo ngay</span>
                  </a>
                </div>
              </div>
            )}

            {/* Paid packages */}
            {paidPkgs.length > 0 && (
              <div className="mb-10">
                <div className="mb-6 flex flex-col items-center gap-2 text-center">
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-black text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200">
                    <FiTag size={15} />
                    {FEATURE_FLAGS.onlineQrPayment ? '4 gói nạp - mỗi gói dùng 3 tháng' : '4 lộ trình luyện thi · mỗi lộ trình 3 tháng'}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4 items-stretch">
                    {paidPkgs.map(pkg => {
                      const discount = appliedDiscount?.package_id === pkg.id ? appliedDiscount : null;
                      return (
                        <PlanCard
                          key={pkg.id} pkg={pkg} isVip={!!isVip}
                          user={user}
                          onCheckout={handleCheckout}
                          discount={discount}
                          onApplyCoupon={handleApplyCoupon}
                          onRemoveCoupon={handleRemoveCoupon}
                          selectedPkg={selectedPkg}
                          onSelectPkg={setSelectedPkg}
                        />
                      );
                    })}
                </div>
              </div>
            )}
          </>
        )}

        {/* Feature comparison */}
        <div className="mt-16 max-w-4xl mx-auto">
          <h3 className="text-xl font-black text-slate-900 dark:text-white text-center mb-6">So sánh tính năng</h3>
          <div className="bg-white rounded-3xl shadow-md border border-slate-200/90 overflow-hidden dark:border-slate-800 dark:bg-[#11192c]">
            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[500px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/90 border-b border-slate-100 dark:border-slate-800">
                  <th className="text-left px-5 py-3.5 font-bold text-slate-600 dark:text-slate-300">Tính năng</th>
                  <th className="text-center px-3 py-3.5">
                    <div className="flex flex-col items-center gap-0.5">
                      <div className="w-6 h-6 bg-slate-300 dark:bg-slate-700 rounded-lg flex items-center justify-center">
                        <span className="text-white text-[10px] font-black">F</span>
                      </div>
                      <span className="font-bold text-slate-500 dark:text-slate-400 text-xs">Miễn phí</span>
                    </div>
                  </th>
                  <th className="text-center px-3 py-3.5">
                    <div className="flex flex-col items-center gap-0.5">
                      <FaCrown className="text-indigo-500 dark:text-indigo-400" size={18} />
                      <span className="font-bold text-indigo-600 dark:text-indigo-300 text-xs">VIP</span>
                    </div>
                  </th>
                  <th className="text-center px-3 py-3.5">
                    <div className="flex flex-col items-center gap-0.5">
                      <FaStar className="text-amber-500 dark:text-amber-400" size={18} />
                      <span className="font-bold text-amber-600 dark:text-amber-300 text-xs">Pre</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {/* Static comparison rows */}
                {([
                  { feat: 'Đề thi cơ bản', free: true, vip: true, pre: true },
                  { feat: 'Đề thi cao cấp (VIP/Pre)', free: false, vip: true, pre: true },
                  { feat: 'Trợ lý & phân tích bằng AI', free: 'AI cơ bản', vip: 'AI cao cấp', pre: 'AI cao cấp' },
                  { feat: 'Gợi ý học tập bằng AI', free: 'Gợi ý cơ bản', vip: 'Cá nhân hóa', pre: 'Cá nhân hóa' },
                  { feat: 'Phân tích tiến bộ bằng AI', free: 'Tổng quan', vip: 'Chuyên sâu', pre: 'Chuyên sâu' },
                  { feat: 'Video giải đề chi tiết', free: false, vip: false, pre: true },
                  { feat: 'Hỏi đáp 1-1 với giảng viên', free: false, vip: false, pre: true },
                  { feat: 'Theo dõi lịch sử thi', free: true, vip: true, pre: true },
                  { feat: 'Bảng xếp hạng', free: true, vip: true, pre: true },
                  { feat: 'Hỗ trợ ưu tiên', free: false, vip: false, pre: true },
                ] as { feat: string; free: ComparisonValue; vip: ComparisonValue; pre: ComparisonValue }[]).map((row, i) => (
                  <tr key={i} className={i % 2 === 0 ? 'bg-white dark:bg-[#11192c]' : 'bg-slate-50/60 dark:bg-slate-900/45'}>
                    <td className="px-5 py-3 font-semibold text-slate-700 dark:text-slate-200">{row.feat}</td>
                    <td className="text-center px-3 py-3">
                      <ComparisonCell value={row.free} tier="free" />
                    </td>
                    <td className="text-center px-3 py-3">
                      <ComparisonCell value={row.vip} tier="vip" />
                    </td>
                    <td className="text-center px-3 py-3">
                      <ComparisonCell value={row.pre} tier="pre" />
                    </td>
                  </tr>
                ))}

                {/* Dynamic features from DB if any */}
                {comparisonFeatures.length > 0 && comparisonFeatures
                  .filter(feat => !/\bAI\b/i.test(String(feat.feature_name || '')))
                  .map((feat) => (
                  <tr key={`db-${feat.id}`} className="bg-white dark:bg-[#11192c]">
                    <td className="px-5 py-3 font-semibold text-slate-700 dark:text-slate-200">{feat.feature_name}</td>
                    <td className="text-center px-3 py-3">
                      {feat.basic_has ? <span className="text-emerald-500 dark:text-emerald-400 font-bold">✓</span> : <span className="text-slate-300 dark:text-slate-600 font-bold">—</span>}
                    </td>
                    <td className="text-center px-3 py-3">
                      {feat.vip_has ? <span className="text-emerald-500 dark:text-emerald-400 font-bold">✓</span> : <span className="text-slate-300 dark:text-slate-600 font-bold">—</span>}
                    </td>
                    <td className="text-center px-3 py-3">
                      {feat.premium_has ? <span className="text-emerald-500 dark:text-emerald-400 font-bold">✓</span> : <span className="text-slate-300 dark:text-slate-600 font-bold">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PlanCard({ pkg, isVip, user, onCheckout, discount, onApplyCoupon, onRemoveCoupon, selectedPkg, onSelectPkg }: {
  pkg: VipPackage;
  isVip: boolean;
  user: any;
  onCheckout: (p: VipPackage, selectedSubjectCode?: string | null) => void;
  discount?: Discount | null;
  onApplyCoupon?: (p: VipPackage, codeOverride?: string, selectedSubjectCode?: string | null) => Promise<boolean>;
  onRemoveCoupon?: () => void;
  selectedPkg?: VipPackage | null;
  onSelectPkg?: (p: VipPackage | null) => void;
}) {
  const colors = deriveColor(pkg);
  const isPre = isPrePackage(pkg);
  const isFree = isFreePackage(pkg);
  const packageCovered = user ? isPackageCovered(pkg, user) : false;
  const [localCoupon, setLocalCoupon] = useState('');
  const [localCouponLoading, setLocalCouponLoading] = useState(false);
  const [localCouponError, setLocalCouponError] = useState('');
  const subjectChoices = packageRequiresSubjectChoice(pkg)
    ? getPackageSubjects(pkg).filter(subject => subject !== '*')
    : [];
  const subjectChoiceKey = subjectChoices.join('|');
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');

  useEffect(() => {
    if (subjectChoices.length === 0) {
      if (selectedSubjectCode) setSelectedSubjectCode('');
      return;
    }
    if (!subjectChoices.includes(selectedSubjectCode)) {
      setSelectedSubjectCode(getDefaultSubjectCode(pkg, user));
    }
  }, [pkg, subjectChoiceKey, selectedSubjectCode, user]);

  // Pad all cards to the same number of features (9 = max across all tiers)
  const MAX_FEATURES = 9;
  const paddedFeatures = [
    ...(pkg.features || []),
    ...Array(Math.max(0, MAX_FEATURES - (pkg.features || []).length)).fill(null),
  ];

  const handleLocalApply = async () => {
    if (!onApplyCoupon || !localCoupon.trim()) return;
    setLocalCouponLoading(true);
    setLocalCouponError('');
    try {
      const ok = await onApplyCoupon(pkg, localCoupon, activeSubjectCode || null);
      if (ok) {
        setLocalCoupon('');
      } else {
        setLocalCouponError('Mã không áp dụng cho gói này');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Mã không hợp lệ';
      setLocalCouponError(msg);
    } finally {
      setLocalCouponLoading(false);
    }
  };

  const isSelected = selectedPkg?.id === pkg.id;
  const isUnselected = selectedPkg && !isSelected;
  const activeSubjectCode = subjectChoices.length > 0
    ? selectedSubjectCode || getDefaultSubjectCode(pkg, user)
    : '';
  const activeDiscount = discount
    && (!subjectChoices.length || !discount.subject_code || discount.subject_code === activeSubjectCode)
    ? discount
    : null;
  const salePrice = activeSubjectCode ? getSubjectPrice(pkg, activeSubjectCode) : getPackageStartingPrice(pkg);
  const originalPrice = activeSubjectCode ? getSubjectOriginalPrice(pkg, activeSubjectCode) : getPackageStartingOriginalPrice(pkg);
  const hasSalePrice = originalPrice > salePrice;
  const salePercent = hasSalePrice ? Math.round((1 - salePrice / originalPrice) * 100) : 0;
  const displayPrice = activeDiscount ? activeDiscount.final_amount : salePrice;
  const crossedPrice = activeDiscount ? salePrice : hasSalePrice ? originalPrice : null;
  const badgeText = activeDiscount
    ? `-${activeDiscount.discount_amount.toLocaleString('vi-VN')}đ`
    : hasSalePrice
      ? `-${salePercent}%`
      : '';

  return (
    <div
      onClick={() => onSelectPkg && onSelectPkg(pkg)}
      className={`relative flex flex-col bg-white dark:bg-[#11192c] rounded-3xl shadow-lg border-2 overflow-hidden transition-all duration-300 cursor-pointer
        ${isSelected ? 'border-sky-500 dark:border-sky-400 shadow-sky-500/20 ring-4 ring-sky-500/20 scale-[1.02] z-10' : colors.border}
        ${isUnselected ? 'opacity-85 hover:opacity-100' : 'hover:shadow-xl hover:-translate-y-0.5'}
      `}
    >
      {isSelected && (
        <div className="absolute top-0 right-0 bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 px-3 py-1 rounded-bl-xl text-[10px] font-black shadow-md flex items-center gap-1 z-20 animate-in slide-in-from-top-2">
          <FiCheck size={10} /> ĐÃ CHỌN
        </div>
      )}
      {/* Header */}
      <div className={`bg-gradient-to-r ${colors.gradient} p-4 text-white pt-6 text-center flex flex-col items-center`}>
        <div className="relative w-full text-center flex flex-col items-center">
          <h3 className="text-lg font-black">{getPackageDisplayName(pkg)}</h3>
          <p className="text-white/75 text-xs mt-0.5">{pkg.duration_days} ngày</p>
          {isPre && !isSelected && (
            <div className="absolute right-0 top-0 bg-white/20 rounded-xl p-1.5 text-center">
              <FaVideo size={16} className="mx-auto text-white" />
              <span className="text-[8px] font-bold text-white/85 block mt-0.5">Cố vấn</span>
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-col items-center gap-1.5">
          <div className="flex items-baseline justify-center gap-1">
            <span className="text-4xl font-black tracking-normal">{displayPrice.toLocaleString('vi-VN')}</span>
            <span className="text-base font-bold text-white/80">đ</span>
          </div>
          {pkg.requires_subject_choice && (
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white/90">
              Từ giá môn
            </span>
          )}
          {crossedPrice !== null && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-base font-black line-through text-white/60">
                {crossedPrice.toLocaleString('vi-VN')}đ
              </span>
              {badgeText && (
                <span className="rounded-2xl border border-white/70 bg-white px-3 py-1 text-sm font-black text-orange-500 shadow-sm">
                  {badgeText}
                </span>
              )}
            </div>
          )}
          {pkg.price_note && (
            <p className="max-w-[220px] text-center text-[10px] font-bold leading-snug text-white/90">
              {pkg.price_note}
            </p>
          )}
          {pkg.original_price_note && (
            <p className="max-w-[220px] text-center text-[9px] leading-snug text-white/60">
              Giá gốc: {pkg.original_price_note}
            </p>
          )}
        </div>
        <p className="text-white/80 text-[10px] mt-1.5 min-h-[30px] line-clamp-2 text-center">
          {getPackageDescription(pkg)}
        </p>
      </div>

      {/* Features */}
      <div className="p-4 sm:p-5 flex flex-col flex-1">
        <ul className="space-y-2.5 flex-1 mt-1">
          {paddedFeatures.map((feat, i) =>
            feat ? (
              <li key={i} className="flex items-start gap-2.5">
                <FaCheckCircle size={15} className={`${colors.icon} mt-0.5 shrink-0`} />
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200 leading-snug">{feat}</span>
              </li>
            ) : (
              <li key={`pad-${i}`} className="flex items-start gap-2.5 opacity-0 pointer-events-none select-none" style={{ minHeight: '24px' }} aria-hidden="true" />
            )
          )}
        </ul>

        {/* Mini subject picker */}
        {subjectChoices.length > 0 && (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/90 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wide text-slate-600 dark:text-slate-300">Chọn môn Mini</span>
              {activeSubjectCode && (
                <span className="text-xs font-black text-slate-900 dark:text-sky-300">
                  {getSubjectPrice(pkg, activeSubjectCode).toLocaleString('vi-VN')}đ
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {subjectChoices.map(subject => {
                const selected = activeSubjectCode === subject;
                const covered = !!user && canAccessSubject(user, subject);
                return (
                  <button
                    key={subject}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPkg && onSelectPkg(pkg);
                      if (!covered) setSelectedSubjectCode(subject);
                    }}
                    disabled={covered}
                    className={`min-h-10 rounded-xl border px-2 py-1.5 text-center text-xs font-black transition ${
                      selected
                        ? 'border-sky-600 bg-sky-600 text-white shadow-sm dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                        : covered
                          ? 'cursor-not-allowed border-emerald-200/80 bg-emerald-50/60 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-sky-400'
                    }`}
                  >
                    <span className="block">{SUBJECT_OPTIONS[subject]?.short || subject}</span>
                    <span className={`block text-[10px] font-bold ${selected ? 'text-white/85 dark:text-slate-950/80' : covered ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-400'}`}>
                      {covered ? 'Đã có' : getSubjectPrice(pkg, subject).toLocaleString('vi-VN')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Per-card coupon input (hidden while online QR payment is disabled) */}
        {FEATURE_FLAGS.onlineQrPayment && (
        <div className="mb-4 pt-5 mt-auto">
          {activeDiscount ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs dark:border-emerald-500/35 dark:bg-emerald-500/15">
              <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-200 font-bold">
                <FiCheck size={12} />
                Mã {activeDiscount.code} — Giảm {activeDiscount.discount_amount.toLocaleString('vi-VN')}đ
              </div>
              <button onClick={(e) => { e.stopPropagation(); onRemoveCoupon && onRemoveCoupon(); }}
                className="text-rose-500 hover:text-rose-700 font-semibold">✕</button>
            </div>
          ) : (
            <div className="flex gap-1.5">
              <input
                type="text"
                value={localCoupon}
                onClick={(e) => e.stopPropagation()}
                onChange={e => { setLocalCoupon(e.target.value.toUpperCase()); setLocalCouponError(''); }}
                onKeyDown={e => e.key === 'Enter' && handleLocalApply()}
                placeholder="Mã giảm giá"
                className="flex-1 px-3 py-2 border border-slate-200 bg-slate-50 rounded-xl text-xs font-mono uppercase tracking-wider text-slate-900 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500" />
              <button
                onClick={(e) => { e.stopPropagation(); handleLocalApply(); }}
                disabled={localCouponLoading || !localCoupon.trim()}
                className="px-3.5 py-2 bg-sky-100 hover:bg-sky-200 text-sky-700 text-xs font-extrabold rounded-xl disabled:opacity-40 transition-colors dark:bg-sky-500/20 dark:text-sky-200 dark:hover:bg-sky-500/30">
                {localCouponLoading ? '...' : 'OK'}
              </button>
            </div>
          )}
          {localCouponError && (
            <p className="mt-1 text-xs text-rose-500 dark:text-rose-400">{localCouponError}</p>
          )}
        </div>
        )}

        {packageCovered ? (
          <div className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 py-3 text-sm font-black text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300">
            <FiCheck size={16} />
            <span>Đã có gói này</span>
          </div>
        ) : !FEATURE_FLAGS.onlineQrPayment && !isFree ? (
          <a
            href={MOLY_ZALO_URL}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0068ff] py-3.5 text-sm font-black text-white shadow-md shadow-[#0068ff]/20 transition-all hover:bg-[#0055d4]"
          >
            <FiMessageCircle size={16} />
            <span>Liên hệ Zalo {MOLY_ZALO_DISPLAY}</span>
          </a>
        ) : (
        <button
          onClick={(e) => { e.stopPropagation(); if (!packageCovered) onCheckout(pkg, activeSubjectCode || null); }}
          disabled={packageCovered}
          className={`w-full mt-5 py-3.5 rounded-xl font-black text-sm transition-all shadow-md text-white
            ${isPre
              ? 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700'
              : isFree
              ? 'bg-gradient-to-r from-slate-500 to-slate-600 hover:from-slate-600 hover:to-slate-700'
              : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
        >
          {isFree ? 'Miễn phí'
            : !isVip ? 'Nâng cấp ngay'
            : isPre ? 'Nâng cấp lên Pre'
            : 'Gia hạn ngay'}
        </button>
        )}
      </div>
    </div>
  );
}
