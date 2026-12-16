'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { FiAlertCircle, FiArrowRight, FiEye, FiEyeOff, FiLock, FiMail, FiUser } from 'react-icons/fi';
import { register, googleAuth, getCurrentUser, isAuthSessionData } from '@/lib/api/auth';
import { useAuthStore } from '@/lib/store/authStore';
import { getDefaultAdminRoute } from '@/lib/utils/permissions';
import { parseAuthFormError, type ParsedAuthFormErrors } from '@/lib/utils/authFormErrors';
import { useLanguage } from '@/context/LanguageContext';
import PasswordStrengthIndicator from './PasswordStrengthIndicator';
import SocialAuthButtons from './SocialAuthButtons';
import TermsModal from './TermsModal';
import TurnstileBox, { isTurnstileEnabled } from './TurnstileBox';

export default function RegisterForm() {
  const router = useRouter();
  const { login: setAuth, setLoading } = useAuthStore();
  const { t } = useLanguage();

  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
    full_name: '',
  });
  const [errors, setErrors] = useState<ParsedAuthFormErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [termsModalType, setTermsModalType] = useState<'terms' | 'privacy'>('terms');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [needsRegistration, setNeedsRegistration] = useState(false);

  useEffect(() => {
    setNeedsRegistration(new URLSearchParams(window.location.search).get('reason') === 'consent');
  }, []);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const inputBaseClass = 'auth-login-input w-full rounded-2xl border px-4 py-3.5 pl-12 font-semibold text-[#1f1a17] caret-[#c1121f] shadow-[0_12px_30px_rgba(90,54,24,0.08)] outline-none transition-all placeholder:font-normal placeholder:text-[#9e8c80] focus:border-[#c1121f] focus:ring-4 focus:ring-[#c1121f]/12 disabled:cursor-not-allowed disabled:opacity-60';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const fieldName = name as keyof ParsedAuthFormErrors;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[fieldName] || errors.general) {
      setErrors((prev) => ({ ...prev, [fieldName]: undefined, general: undefined }));
    }
  };

  const ensureTermsAccepted = () => {
    if (acceptedTerms && ageConfirmed) return true;
    if (!ageConfirmed) { setErrors({ general: t("auth.ageRequired") }); return false; }
    const message = t('auth.registerTermsRequired');
    setErrors({ general: message, terms: message });
    return false;
  };

  const validateForm = () => {
    const newErrors: typeof errors = {};
    const username = formData.username.trim();
    const email = formData.email.trim();
    if (!username) {
      newErrors.username = t('auth.requiredUsername');
    } else if (username.length < 3 || username.length > 30) {
      newErrors.username = 'Tên đăng nhập phải có từ 3 đến 30 ký tự.';
    } else if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      newErrors.username = t('auth.usernameInvalid');
    }
    if (!email) {
      newErrors.email = t('auth.requiredEmail');
    } else if (!/\S+@\S+\.\S+/.test(email)) {
      newErrors.email = t('auth.invalidEmail');
    }
    if (!formData.password) {
      newErrors.password = t('auth.requiredPassword');
    } else if (formData.password.length < 8) {
      newErrors.password = t('auth.passwordMin8');
    } else if (!/[A-Za-z]/.test(formData.password) || !/\d/.test(formData.password)) {
      newErrors.password = 'Mật khẩu phải chứa ít nhất 1 chữ cái và 1 chữ số.';
    }
    if (!formData.confirmPassword) {
      newErrors.confirmPassword = t('auth.confirmRequired');
    } else if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = t('auth.passwordMismatch');
    }
    if (!ageConfirmed) newErrors.general = t("auth.ageRequired");
    if (!acceptedTerms) {
      newErrors.terms = 'Bạn cần đồng ý Điều khoản sử dụng và Chính sách bảo mật.';
    }
    if (isTurnstileEnabled && !turnstileToken) {
      newErrors.general = 'Vui lòng chờ xác minh bảo mật hoàn tất trước khi đăng ký.';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    setIsSubmitting(true);
    setLoading(true);
    setErrors({});

    try {
      const username = formData.username.trim();
      const email = formData.email.trim().toLowerCase();
      const fullName = formData.full_name.trim();
      const response = await register({
        username,
        email,
        password: formData.password,
        full_name: fullName || username,
        acceptedTerms,
        ageConfirmed,
        turnstileToken,
      });
      if (response.success && response.data) {
        if (!isAuthSessionData(response.data)) {
          router.push(`/login?verification=sent&email=${encodeURIComponent(email)}`);
          return;
        }
        const { user: registerUser, token, refreshToken } = response.data;
        setAuth(registerUser, token, refreshToken);
        let effectiveUser = registerUser;
        try {
          const me = await getCurrentUser();
          if (me?.success && me?.data?.user) {
            effectiveUser = me.data.user;
            setAuth(effectiveUser, me.data.token || token, refreshToken);
          }
        } catch {
          /* Keep fallback */
        }
        router.push(getDefaultAdminRoute(effectiveUser));
      } else {
        setErrors({ general: response.message || 'Máy chủ không xác nhận được kết quả đăng ký. Vui lòng thử lại.' });
      }
    } catch (error: unknown) {
      setErrors(parseAuthFormError(error, 'register', t('auth.registerFailed')));
    } finally {
      setTurnstileToken('');
      setTurnstileResetKey(key => key + 1);
      setIsSubmitting(false);
      setLoading(false);
    }
  };

  const handleGoogleAccessToken = async (accessToken: string) => {
    if (!accessToken) return;
    if (!ensureTermsAccepted()) return;
    setIsSubmitting(true);
    setLoading(true);
    setErrors({});

    try {
      const response = await googleAuth({
        accessToken,
        acceptedTerms,
        ageConfirmed,
        intent: 'register',
      });
      if (response.success && response.data) {
        const { user: loginUser, token, refreshToken } = response.data;
        setAuth(loginUser, token, refreshToken);
        let effectiveUser = loginUser;
        try {
          const me = await getCurrentUser();
          if (me?.success && me?.data?.user) {
            effectiveUser = me.data.user;
            setAuth(effectiveUser, me.data.token || token, refreshToken);
          }
        } catch {
          /* Keep fallback */
        }
        router.push(getDefaultAdminRoute(effectiveUser));
      } else {
        setErrors({ general: response.message || t('auth.googleRegisterFailed') });
      }
    } catch (error: any) {
      setErrors({ general: error.response?.data?.message || t('auth.googleRegisterFailed') });
    } finally {
      setIsSubmitting(false);
      setLoading(false);
    }
  };

  const handleGoogleError = (err?: { type?: string; message?: string }) => {
    if (err?.type === 'popup_closed') {
      return;
    }
    if (err?.type === 'popup_blocked') {
      setErrors({
        general: 'Trình duyệt đang chặn cửa sổ đăng ký Google (Pop-up). Vui lòng cho phép Pop-up trên thanh địa chỉ trình duyệt rồi thử lại.',
      });
      return;
    }
    setErrors({ general: t('auth.googleRegisterFailed') });
  };

  const handleGoogleNotConfigured = () => {
    setErrors({ general: t('auth.googleRegisterNotConfigured') });
  };

  const handleFacebookLogin = () => {
    if (!ensureTermsAccepted()) return;
    if (typeof window === 'undefined') return;

    setIsSubmitting(true);
    setLoading(true);
    setErrors({});

    const redirect = `${window.location.origin}/auth/facebook/callback`;
    const authUrl = `/api/auth/facebook?redirect=${encodeURIComponent(redirect)}&intent=register&ageConfirmed=${ageConfirmed}&acceptedTerms=${acceptedTerms}`;
    window.location.href = authUrl;
  };

  return (
    <div className="auth-login-form w-full max-w-md">
      <div className="mb-7 text-center">
        <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-gradient-to-r from-[#df1f24] to-[#f2a34a]" />
        <h1 className="text-3xl font-black tracking-tight text-[#2d2926] sm:text-4xl">{t('auth.registerTitle')}</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm font-semibold leading-relaxed text-[#3f352f]">
          {needsRegistration ? t('auth.socialRegistrationRequired') : t('auth.registerSubtitle')}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
        {errors.general && (
          <div role="alert" aria-live="assertive" className="flex items-start gap-3 rounded-2xl border-2 border-red-400 bg-red-50 px-4 py-3.5 text-red-800 shadow-sm">
            <FiAlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-black">Không thể tạo tài khoản</p>
              <p className="mt-0.5 text-sm font-semibold leading-relaxed">{errors.general}</p>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="username" className="mb-2 block text-sm font-black text-[#342a24]">{t('auth.username')}</label>
          <div className="relative">
            <FiUser className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#bd111c]" />
            <input
              type="text"
              id="username"
              name="username"
              autoComplete="username"
              value={formData.username}
              onChange={handleChange}
              disabled={isSubmitting}
              className={`${inputBaseClass} ${errors.username ? 'border-red-500' : 'border-white/80'}`}
              placeholder={t('auth.usernamePlaceholder')}
            />
          </div>
          {errors.username && <p className="mt-1.5 text-sm text-red-600">{errors.username}</p>}
        </div>

        <div>
          <label htmlFor="full_name" className="mb-2 block text-sm font-black text-[#342a24]">
            {t('auth.fullName')} <span className="font-bold text-[#6d5b4f]">({t('auth.optional')})</span>
          </label>
          <div className="relative">
            <FiUser className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#bd111c]" />
            <input
              type="text"
              id="full_name"
              name="full_name"
              autoComplete="name"
              value={formData.full_name}
              onChange={handleChange}
              disabled={isSubmitting}
              className={`${inputBaseClass} ${errors.full_name ? 'border-red-500' : 'border-white/80'}`}
              placeholder={t('auth.fullNamePlaceholder')}
            />
          </div>
          {errors.full_name && <p className="mt-1.5 text-sm font-semibold text-red-700">{errors.full_name}</p>}
        </div>

        <div>
          <label htmlFor="email" className="mb-2 block text-sm font-black text-[#342a24]">{t('auth.email')}</label>
          <div className="relative">
            <FiMail className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#bd111c]" />
            <input
              type="email"
              id="email"
              name="email"
              autoComplete="email"
              value={formData.email}
              onChange={handleChange}
              disabled={isSubmitting}
              className={`${inputBaseClass} ${errors.email ? 'border-red-500' : 'border-white/80'}`}
              placeholder={t('auth.emailPlaceholder')}
            />
          </div>
          {errors.email && <p className="mt-1.5 text-sm text-red-600">{errors.email}</p>}
        </div>

        <div>
          <label htmlFor="password" className="mb-2 block text-sm font-black text-[#342a24]">{t('auth.password')}</label>
          <div className="relative">
            <FiLock className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#bd111c]" />
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              name="password"
              autoComplete="new-password"
              value={formData.password}
              onChange={handleChange}
              disabled={isSubmitting}
              className={`${inputBaseClass} pr-12 ${errors.password ? 'border-red-500' : 'border-white/80'}`}
              placeholder={t('auth.passwordPlaceholder')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8c786a] transition-colors hover:bg-[#f6ebe2] hover:text-[#bd111c]"
            >
              {showPassword ? <FiEyeOff className="h-4 w-4" /> : <FiEye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && <p className="mt-1.5 text-sm font-semibold text-red-700">{errors.password}</p>}
          <PasswordStrengthIndicator password={formData.password} />
        </div>

        <div>
          <label htmlFor="confirmPassword" className="mb-2 block text-sm font-black text-[#342a24]">{t('auth.confirmPassword')}</label>
          <div className="relative">
            <FiLock className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#bd111c]" />
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              value={formData.confirmPassword}
              onChange={handleChange}
              disabled={isSubmitting}
              className={`${inputBaseClass} pr-12 ${errors.confirmPassword ? 'border-red-500' : 'border-white/80'}`}
              placeholder={t('auth.confirmPasswordPlaceholder')}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8c786a] transition-colors hover:bg-[#f6ebe2] hover:text-[#bd111c]"
            >
              {showConfirmPassword ? <FiEyeOff className="h-4 w-4" /> : <FiEye className="h-4 w-4" />}
            </button>
          </div>
          {errors.confirmPassword && <p className="mt-1.5 text-sm text-red-600">{errors.confirmPassword}</p>}
        </div>

        <div className="rounded-2xl bg-white/60 dark:bg-slate-900 p-3 text-sm text-stone-800">
          <label className="flex items-center gap-2 font-semibold"><input type="checkbox" required checked={ageConfirmed} onChange={e => setAgeConfirmed(e.target.checked)} />{t("auth.ageConfirm")}</label>
          <p className="mt-1 text-xs">{t("auth.ageRequired")} <a className="underline" href="mailto:khlyp05@gmail.com">khlyp05@gmail.com</a></p>
        </div>
        <div className="flex items-start rounded-2xl border border-white/60 bg-white/35 dark:bg-slate-900 dark:border-slate-700 p-3">
          <input
            type="checkbox"
            id="terms"
            required
            checked={acceptedTerms}
            onChange={(event) => {
              const checked = event.target.checked;
              setAcceptedTerms(checked);
              if (checked && (errors.terms || errors.general)) {
                setErrors((current) => ({
                  ...current,
                  terms: undefined,
                  general: undefined,
                }));
              } else if (errors.terms) {
                setErrors((current) => ({ ...current, terms: '' }));
              }
            }}
            className="mt-0.5 h-4 w-4 rounded border-[#d8bca0] text-[#c1121f] focus:ring-[#c1121f]"
          />
          <label htmlFor="terms" className="ml-2 text-sm font-semibold leading-relaxed text-[#44372f] dark:text-slate-100">
            {t('auth.registerConsentPrefix')}{' '}
            <button
              type="button"
              onClick={() => { setTermsModalType('terms'); setShowTermsModal(true); }}
              className="font-bold text-[#bd111c] hover:text-[#8d0d14] hover:underline dark:text-rose-300 dark:hover:text-rose-200"
            >
              {t('auth.terms')}
            </button>
            {' '}{t('auth.and')}{' '}
            <button
              type="button"
              onClick={() => { setTermsModalType('privacy'); setShowTermsModal(true); }}
              className="font-bold text-[#bd111c] hover:text-[#8d0d14] hover:underline dark:text-rose-300 dark:hover:text-rose-200"
            >
              {t('auth.privacy')}
            </button>
            {/^[.,。]/.test(t('auth.consentSuffix').trim()) ? t('auth.consentSuffix').trim() : ` ${t('auth.consentSuffix').trim()}`}
          </label>
        </div>
        <p className="text-xs leading-relaxed text-[#59493e]">{t('auth.registrationPurpose')}</p>
        {errors.terms && <p className="-mt-2 text-sm font-semibold text-red-600">{errors.terms}</p>}

        {isTurnstileEnabled && (
          <TurnstileBox
            action="register"
            disabled={isSubmitting}
            resetKey={turnstileResetKey}
            onTokenChange={setTurnstileToken}
          />
        )}

        <button
          type="submit"
          disabled={isSubmitting || (isTurnstileEnabled && !turnstileToken)}
          className="group flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#df1f24] to-[#a80f14] px-4 py-3.5 font-black text-white shadow-[0_18px_34px_rgba(190,28,32,0.28)] transition-all hover:translate-y-[-1px] hover:shadow-[0_22px_42px_rgba(190,28,32,0.34)] focus:outline-none focus:ring-4 focus:ring-[#c1121f]/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="h-5 w-5 animate-spin text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {t('auth.registering')}
            </span>
          ) : (
            <>
              {t('auth.createAccount')}
              <FiArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </>
          )}
        </button>

        <SocialAuthButtons
          dividerLabel={t('auth.socialRegister')}
          disabled={isSubmitting}
          onGoogleAccessToken={handleGoogleAccessToken}
          onGoogleError={handleGoogleError}
          onGoogleNotConfigured={handleGoogleNotConfigured}
          onFacebookClick={handleFacebookLogin}
          onBeforeSocialAuth={ensureTermsAccepted}
        />
      </form>

      <p className="mt-6 text-center text-sm font-semibold text-[#44372f]">
        {t('auth.haveAccount')} <Link href="/login" className="font-black text-[#bd111c] hover:text-[#8d0d14]">{t('auth.loginNow')}</Link>
      </p>

      <TermsModal isOpen={showTermsModal} onClose={() => setShowTermsModal(false)} type={termsModalType} />
    </div>
  );
}
