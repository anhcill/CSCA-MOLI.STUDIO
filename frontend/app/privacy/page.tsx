import Header from '@/components/layout/Header';
import { CookieSettings } from '@/components/privacy/AnalyticsConsent';
import PrivacyContent, { privacyDate } from '@/components/privacy/PrivacyContent';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-stone-50">
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-bold text-stone-900">Chính sách bảo mật</h1>
        <p className="mt-2 text-sm text-stone-600">Cập nhật ngày {privacyDate}</p>
        <div className="mt-6 space-y-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-8">
          <CookieSettings />
          <PrivacyContent />
        </div>
      </main>
    </div>
  );
}
