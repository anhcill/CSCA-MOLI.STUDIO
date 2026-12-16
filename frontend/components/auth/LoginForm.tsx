'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  login,
  googleAuth,
  getCurrentUser,
  verifyOtp,
  resendOtp,
  resendVerificationEmail,
  getDeviceLoginStatus,
  selectDeviceLoginTarget,
  approveDeviceLogin,
  sendDeviceReplacementOtp,
  verifyDeviceReplacementOtp,
  startAdminMfaSetup,
  confirmAdminMfaSetup,
  verifyAdminMfa,
  type AdminMfaSetupData,
  type AuthResponse,
  type DeviceLimitData,
  type OtpVerifyResponse,
  type User,
} from '@/lib/api/auth';
import { useAuthStore } from '@/lib/store/authStore';
import { getDefaultAdminRoute } from '@/lib/utils/permissions';
import { parseAuthFormError } from '@/lib/utils/authFormErrors';
import { useLanguage } from '@/context/LanguageContext';
import axiosInstance from '@/lib/utils/axios';
import SocialAuthButtons from './SocialAuthButtons';
import TermsModal from './TermsModal';
import TurnstileBox, { isTurnstileEnabled } from './TurnstileBox';
import { FiAlertCircle, FiArrowRight, FiEye, FiEyeOff, FiLock, FiMessageCircle, FiMonitor, FiPhone, FiShield, FiUser } from 'react-icons/fi';

export default function LoginForm() {
  const router = useRouter();
  const {
    login: setAuth,
    logout: clearAuth,
    setLoading,
    isAuthenticated,
  } = useAuthStore();
  const { t, format } = useLanguage();

  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });
  const [errors, setErrors] = useState<{ email?: string; password?: string; general?: string }>({});
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loginAttempts, setLoginAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [termsModalType, setTermsModalType] = useState<'terms' | 'privacy'>('terms');
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [verificationResending, setVerificationResending] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileResetKey(key => key + 1);
  };
  // ── OTP Step ────────────────────────────────────────────────────────────────
  const [otpStep, setOtpStep] = useState(false);
  const [pendingChallengeToken, setPendingChallengeToken] = useState('');
  const [otpValues, setOtpValues] = useState(['', '', '', '', '', '']);
  const [otpError, setOtpError] = useState('');
  const [otpResending, setOtpResending] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(0);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [adminMfaStep, setAdminMfaStep] = useState<'verify' | 'setup' | 'backup' | null>(null);
  const [adminMfaToken, setAdminMfaToken] = useState('');
  const [adminMfaEmail, setAdminMfaEmail] = useState('');
  const [adminMfaCode, setAdminMfaCode] = useState('');
  const [adminMfaSetup, setAdminMfaSetup] = useState<AdminMfaSetupData | null>(null);
  const [adminMfaBackupCodes, setAdminMfaBackupCodes] = useState<string[]>([]);
  const [adminMfaError, setAdminMfaError] = useState('');
  const [adminMfaLoading, setAdminMfaLoading] = useState(false);
  const [deviceLimitData, setDeviceLimitData] = useState<DeviceLimitData | null>(null);
  const [deviceApprovalToken, setDeviceApprovalToken] = useState('');
  const [deviceApprovalMessage, setDeviceApprovalMessage] = useState('');
  const [deviceApprovalError, setDeviceApprovalError] = useState('');
  const [deviceApprovalLoading, setDeviceApprovalLoading] = useState(false);
  const [deviceOtpOpen, setDeviceOtpOpen] = useState(false);
  const [deviceOtp, setDeviceOtp] = useState('');
  const [deviceOtpSending, setDeviceOtpSending] = useState(false);
  const [selectedDeviceJti, setSelectedDeviceJti] = useState('');
  const [deviceOtpCountdown, setDeviceOtpCountdown] = useState(0);
  const [deviceLimitNotice, setDeviceLimitNotice] = useState<{
    isLocked?: boolean;
    title: string;
    message: string;
    phone: string;
    zaloUrl: string;
  } | null>(null);

  // OTP countdown timer
  useEffect(() => {
    if (otpCountdown <= 0) return;
    const timer = setInterval(() => {
      setOtpCountdown(prev => {
        if (prev <= 1) { clearInterval(timer); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCountdown]);

  useEffect(() => {
    if (deviceOtpCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setDeviceOtpCountdown(prev => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deviceOtpCountdown]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('verification') === 'sent') {
      const registeredEmail = (params.get('email') || '').trim();
      if (registeredEmail) {
        setFormData(prev => ({ ...prev, email: registeredEmail }));
      }
      setSuccessMessage('Đăng ký thành công. Vui lòng kiểm tra email để xác minh tài khoản trước khi đăng nhập.');
      params.delete('verification');
      params.delete('email');
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
    const token = params.get('deviceApproval') || '';
    if (token) setDeviceApprovalToken(token);
    const requestToken = params.get('deviceRequest') || '';
    if (requestToken) {
      getDeviceLoginStatus(requestToken)
        .then(response => {
          if (response.deviceLimit) {
            setDeviceLimitData(response.deviceLimit);
            setSelectedDeviceJti(response.deviceLimit.targetSessionJti || '');
          }
        })
        .catch((error: any) => setErrors({ general: error.response?.data?.message || 'Yêu cầu thay thiết bị không còn hợp lệ.' }));
    }
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (deviceLimitNotice) setDeviceLimitNotice(null);
    if (errors.general) setErrors((prev) => ({ ...prev, general: undefined }));
    if (errors[name as keyof typeof errors]) {
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    }
  };

  const validateForm = () => {
    const newErrors: typeof errors = {};
    const identifier = formData.email.trim();
    if (!identifier) {
      newErrors.email = t('auth.requiredIdentifier');
    } else if (identifier.includes('@') && !/\S+@\S+\.\S+/.test(identifier)) {
      newErrors.email = t('auth.invalidIdentifier');
    }
    if (!formData.password) {
      newErrors.password = t('auth.requiredPassword');
    } else if (formData.password.length < 6) {
      newErrors.password = t('auth.passwordMin6');
    }
    if (isTurnstileEnabled && !turnstileToken) {
      newErrors.general = 'Vui lòng chờ xác minh bảo mật hoàn tất trước khi đăng nhập.';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const isLocked = lockedUntil !== null && Date.now() < lockedUntil;
  const deviceTypeLabel = deviceLimitData?.deviceType === 'mobile' ? 'điện thoại' : 'máy tính';
  const deviceApproveUrl = deviceLimitData?.approveUrl
    || (deviceLimitData?.requestToken && typeof window !== 'undefined'
      ? `${window.location.origin}/login?deviceApproval=${encodeURIComponent(deviceLimitData.requestToken)}`
      : '');
  const deviceQrUrl = deviceApproveUrl
    ? `/api/auth/device-login-requests/${encodeURIComponent(deviceLimitData?.requestToken || '')}/qr`
    : '';

  const getFriendlyDeviceName = (deviceInfo?: string) => {
    const ua = String(deviceInfo || 'Thiết bị không xác định');
    const browser = /Edg\//i.test(ua) ? 'Microsoft Edge'
      : /Chrome\//i.test(ua) ? 'Google Chrome'
        : /Firefox\//i.test(ua) ? 'Mozilla Firefox'
          : /Safari\//i.test(ua) ? 'Safari' : 'Trình duyệt';
    const os = /Windows/i.test(ua) ? 'Windows'
      : /Android/i.test(ua) ? 'Android'
        : /iPhone|iPad|iOS/i.test(ua) ? 'iOS/iPadOS'
          : /Mac OS|Macintosh/i.test(ua) ? 'macOS'
            : /Linux/i.test(ua) ? 'Linux' : 'không rõ hệ điều hành';
    return `${browser} · ${os}`;
  };

  const maskIp = (ip?: string) => {
    if (!ip) return 'IP không xác định';
    if (ip.includes(':')) return `${ip.split(':').slice(0, 2).join(':')}:…`;
    const parts = ip.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : ip;
  };

  const completeAuth = async (user: User, token: string, refreshToken: string) => {
    setAuth(user, token, refreshToken);
    setLoginAttempts(0);

    let effectiveUser = user;
    try {
      const me = await getCurrentUser();
      if (me?.success && me?.data?.user) {
        effectiveUser = me.data.user;
        setAuth(effectiveUser, me.data.token || token, refreshToken);
      }
    } catch {
      // Keep fallback
    }
    const rawRedirect = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('redirect') || ''
      : '';
    if (
      rawRedirect.startsWith('/')
      && !rawRedirect.startsWith('//')
      && !rawRedirect.includes('\\')
      && !/[\u0000-\u0020\u007f]/.test(rawRedirect)
      && !rawRedirect.startsWith('/login')
      && !rawRedirect.startsWith('/register')
    ) {
      router.push(rawRedirect);
      return;
    }
    router.push(getDefaultAdminRoute(effectiveUser));
  };

  const completeAuthData = async (data?: AuthResponse['data'] | OtpVerifyResponse['data']) => {
    if (!data?.user || !data.token || !data.refreshToken) return false;
    await completeAuth(data.user, data.token, data.refreshToken);
    return true;
  };

  const startAdminMfaFlow = async (response: AuthResponse | OtpVerifyResponse) => {
    if (!response.mfaToken) return false;

    setOtpStep(false);
    setAdminMfaToken(response.mfaToken);
    setAdminMfaEmail(response.adminEmail || '');
    setAdminMfaCode('');
    setAdminMfaError('');
    setAdminMfaBackupCodes([]);

    if (response.requiresAdminMfaSetup) {
      setAdminMfaStep('setup');
      setAdminMfaLoading(true);
      try {
        const setupResponse = await startAdminMfaSetup(response.mfaToken);
        setAdminMfaSetup(setupResponse.data);
      } catch (error: any) {
        setAdminMfaError(error.response?.data?.message || 'Khong tao duoc ma QR. Vui long dang nhap lai.');
      } finally {
        setAdminMfaLoading(false);
      }
      return true;
    }

    if (response.requiresAdminMfa) {
      setAdminMfaStep('verify');
      setAdminMfaSetup(null);
      return true;
    }

    return false;
  };

  const handleAdminMfaSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const code = adminMfaCode.trim();
    if (!adminMfaToken || code.length < 6) {
      setAdminMfaError('Nhap ma 6 so trong Microsoft Authenticator.');
      return;
    }

    setAdminMfaLoading(true);
    setAdminMfaError('');
    try {
      const response = adminMfaStep === 'setup'
        ? await confirmAdminMfaSetup(adminMfaToken, code)
        : await verifyAdminMfa(adminMfaToken, code);

      if (response.success && response.data) {
        if (response.backupCodes?.length) {
          setAuth(response.data.user, response.data.token, response.data.refreshToken);
          setAdminMfaBackupCodes(response.backupCodes);
          setAdminMfaStep('backup');
          return;
        }
        await completeAuth(response.data.user, response.data.token, response.data.refreshToken);
      } else {
        setAdminMfaError(response.message || 'Ma Microsoft Authenticator khong dung.');
      }
    } catch (error: any) {
      if (error.response?.data?.code === 'DEVICE_LIMIT_REACHED' && error.response?.data?.data) {
        const limitData = error.response.data.data as DeviceLimitData;
        setAdminMfaStep(null);
        setDeviceLimitData(limitData);
        setSelectedDeviceJti(limitData.targetSessionJti || '');
        setDeviceApprovalError('');
        setDeviceApprovalMessage('');
      } else {
        setAdminMfaError(error.response?.data?.message || 'Ma Microsoft Authenticator khong dung.');
      }
    } finally {
      setAdminMfaLoading(false);
    }
  };

  const finishAdminMfaBackup = async () => {
    const token = sessionStorage.getItem('token');
    const refreshToken = sessionStorage.getItem('refreshToken');
    if (token && refreshToken) {
      try {
        const me = await getCurrentUser();
        if (me?.success && me?.data?.user) {
          router.push(getDefaultAdminRoute(me.data.user));
        }
      } catch {
        router.push('/admin');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || isSubmitting || verificationResending) return;
    if (!validateForm()) return;
    setIsSubmitting(true);
    setLoading(true);
    setErrors({});
    setUnverifiedEmail('');
    setSuccessMessage('');

    try {
      const response = await login({
        email: formData.email.trim(),
        password: formData.password,
        turnstileToken,
      });
      if (response.success) {
        if (await startAdminMfaFlow(response)) {
          setIsSubmitting(false);
          setLoading(false);
          return;
        }

        // ── OTP Flow ──────────────────────────────────────────────────────
        if (response.requiresOtp && response.challengeToken) {
          setPendingChallengeToken(response.challengeToken);
          setOtpStep(true);
          setOtpCountdown(60);
          setOtpValues(['', '', '', '', '', '']);
          setOtpError('');
          setIsSubmitting(false);
          setLoading(false);
          // Focus first OTP input after render
          setTimeout(() => otpInputRefs.current[0]?.focus(), 100);
          return;
        }

        // ── Direct login (no OTP) ─────────────────────────────────────────
        if (!await completeAuthData(response.data)) {
          setErrors({ general: 'Máy chủ không trả về phiên đăng nhập hợp lệ. Vui lòng thử lại.' });
        }
      } else {
        setErrors({ general: response.message || t('auth.loginFailed') });
      }
    } catch (error: any) {
      if (error.response?.data?.code === 'DEVICE_LIMIT_LOCKED') {
        const data = error.response.data.data;
        const phone = data?.contactPhone || '0815913408';
        setDeviceLimitNotice({
          isLocked: true,
          title: 'Tài khoản đã bị tạm khóa thiết bị',
          message: error.response.data.message || 'Tài khoản đã bị tạm khóa do vượt quá số lần thử đăng nhập thiết bị mới. Vui lòng liên hệ Admin qua Zalo để được hỗ trợ mở khóa.',
          phone,
          zaloUrl: data?.contactUrl || `https://zalo.me/${phone}`,
        });
        setErrors({
          general: `${error.response.data.message || 'Tài khoản đã bị tạm khóa do vượt giới hạn thiết bị.'} Vui lòng liên hệ Admin qua Zalo ${phone}.`,
        });
        return;
      }
      if (error.response?.data?.code === 'DEVICE_LIMIT_REACHED' && error.response?.data?.data) {
        if (error.response.data.data.paidPolicy) {
          const phone = error.response.data.data.contactPhone || '0815913408';
          setDeviceLimitNotice({
            isLocked: false,
            title: 'Vượt quá giới hạn thiết bị gói học',
            message: error.response.data.message || 'Tài khoản của bạn đã đạt giới hạn tối đa 2 thiết bị theo chính sách gói học. Thiết bị mới này chưa được cấp phép đăng nhập.',
            phone,
            zaloUrl: error.response.data.data.contactUrl || `https://zalo.me/${phone}`,
          });
          setErrors({
            general: `${error.response.data.message || 'Tài khoản đã đạt giới hạn tối đa thiết bị theo chính sách gói học.'} Vui lòng liên hệ Admin qua Zalo ${phone} để được hỗ trợ.`,
          });
          return;
        }
        setDeviceLimitNotice(null);
        setDeviceLimitData(error.response.data.data as DeviceLimitData);
        setDeviceApprovalMessage('');
        setDeviceApprovalError('');
        setDeviceOtpOpen(false);
        setDeviceOtp('');
        setSelectedDeviceJti(error.response.data.data.targetSessionJti || '');
        setDeviceOtpCountdown(0);
        setErrors({});
        return;
      }
      if (error.response?.data?.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(error.response?.data?.data?.email || formData.email);
        setErrors({ general: error.response?.data?.message || 'Email chưa được xác minh.' });
        return;
      }
      const parsedError = parseAuthFormError(error, 'login', t('auth.loginFailed'));
      if (error.response?.status === 401) {
        const newAttempts = loginAttempts + 1;
        setLoginAttempts(newAttempts);

        if (newAttempts >= 5) {
          const lockDuration = Math.min(5 * 60 * 1000, newAttempts * 60000);
          setLockedUntil(Date.now() + lockDuration);
          setErrors({ general: format('auth.tooManyAttempts', { minutes: Math.ceil(lockDuration / 60000) }) });
        } else {
          const remaining = 5 - newAttempts;
          setErrors({
            ...parsedError,
            general: format('auth.failedWithRemaining', {
              message: parsedError.general || t('auth.loginFailed'),
              remaining,
            }),
          });
        }
      } else {
        setErrors(parsedError);
      }
    } finally {
      resetTurnstile();
      setIsSubmitting(false);
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedEmail || verificationResending || isSubmitting) return;
    if (isTurnstileEnabled && !turnstileToken) {
      setErrors({ general: 'Vui lòng chờ xác minh bảo mật hoàn tất trước khi gửi lại email.' });
      return;
    }
    setVerificationResending(true);
    try {
      const response = await resendVerificationEmail(unverifiedEmail, turnstileToken);
      setErrors({});
      setSuccessMessage(response.message);
      setUnverifiedEmail('');
    } catch (error: any) {
      setErrors({ general: error.response?.data?.message || 'Chưa thể gửi lại email xác minh.' });
    } finally {
      resetTurnstile();
      setVerificationResending(false);
    }
  };

  const handleGoogleAccessToken = async (accessToken: string) => {
    if (!accessToken) return;
    setIsSubmitting(true);
    setLoading(true);
    setErrors({});
    setLoginAttempts(0);

    try {
      const response = await googleAuth({ accessToken });
      if (response.success && await startAdminMfaFlow(response)) {
        return;
      }
      if (response.success && !await completeAuthData(response.data)) {
        setErrors({ general: 'Máy chủ không trả về phiên đăng nhập Google hợp lệ. Vui lòng thử lại.' });
      }
    } catch (error: any) {
      if (error.response?.data?.code === 'LEGAL_CONSENT_REQUIRED') {
        router.replace('/register?reason=consent');
        return;
      }
      if (error.response?.data?.code === 'DEVICE_LIMIT_LOCKED') {
        const data = error.response.data.data;
        const phone = data?.contactPhone || '0815913408';
        setDeviceLimitNotice({
          isLocked: true,
          title: 'Tài khoản đã bị tạm khóa thiết bị',
          message: error.response.data.message || 'Tài khoản đã bị tạm khóa do vượt quá số lần thử đăng nhập thiết bị mới.',
          phone,
          zaloUrl: data?.contactUrl || `https://zalo.me/${phone}`,
        });
        setErrors({
          general: `${error.response.data.message || 'Tài khoản đã bị khóa do vượt giới hạn thiết bị.'} Vui lòng liên hệ Admin qua Zalo ${phone}.`,
        });
        return;
      }
      if (error.response?.data?.code === 'DEVICE_LIMIT_REACHED' && error.response?.data?.data) {
        if (error.response.data.data.paidPolicy) {
          const phone = error.response.data.data.contactPhone || '0815913408';
          setDeviceLimitNotice({
            isLocked: false,
            title: 'Vượt quá giới hạn thiết bị gói học',
            message: error.response.data.message || 'Tài khoản của bạn đã đạt giới hạn tối đa 2 thiết bị theo chính sách gói học. Thiết bị mới này chưa được cấp phép đăng nhập.',
            phone,
            zaloUrl: error.response.data.data.contactUrl || `https://zalo.me/${phone}`,
          });
          setErrors({
            general: `${error.response.data.message || 'Tài khoản đã đạt giới hạn tối đa thiết bị theo chính sách gói học.'} Vui lòng liên hệ Admin qua Zalo ${phone} để được hỗ trợ.`,
          });
          return;
        }
        setDeviceLimitNotice(null);
        const limitData = error.response.data.data as DeviceLimitData;
        setDeviceLimitData(limitData);
        setSelectedDeviceJti(limitData.targetSessionJti || '');
        setDeviceApprovalError('');
        setDeviceApprovalMessage('');
      } else {
        setErrors({ general: error.response?.data?.message || t('auth.googleLoginFailed') });
      }
    } finally {
      setIsSubmitting(false);
      setLoading(false);
    }
  };

  const handleGoogleError = (err?: { type?: string; message?: string }) => {
    if (err?.type === 'popup_closed') {
      return;
    }
    if (
      err?.type === 'popup_blocked' ||
      err?.type === 'popup_failed_to_open' ||
      err?.type === 'failed_to_open'
    ) {
      setErrors({
        general:
          'Trình duyệt đang chặn cửa sổ đăng nhập Google (Pop-up). Vui lòng bấm vào biểu tượng [Pop-up bị chặn] trên thanh địa chỉ trình duyệt (bên phải URL), chọn "Luôn cho phép" rồi bấm lại Google.',
      });
      return;
    }
    setErrors({ general: t('auth.googleLoginFailed') });
  };

  const handleGoogleNotConfigured = () => {
    setErrors({ general: t('auth.googleLoginNotConfigured') });
  };

  const isDev = process.env.NODE_ENV === 'development' || (typeof window !== 'undefined' && window.location.hostname === 'localhost');

  const handleDevLogin = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setLoading(true);
    setErrors({});
    try {
      const res = await axiosInstance.post('/auth/dev-login');
      if (res.data?.success && res.data?.data) {
        await completeAuthData(res.data.data);
      }
    } catch (err: any) {
      setErrors({ general: err.response?.data?.message || 'Dev login failed' });
    } finally {
      setIsSubmitting(false);
      setLoading(false);
    }
  };

  const handleFacebookLogin = () => {
    if (typeof window === 'undefined') return;

    setIsSubmitting(true);
    setLoading(true);
    setErrors({});
    setLoginAttempts(0);

    const redirect = `${window.location.origin}/auth/facebook/callback`;
    const authUrl = `/api/auth/facebook?redirect=${encodeURIComponent(redirect)}`;
    window.location.href = authUrl;
  };

  // ── OTP Handlers ──────────────────────────────────────────────────────────────
  const handleOtpChange = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const newOtp = [...otpValues];
    newOtp[index] = digit;
    setOtpValues(newOtp);
    setOtpError('');

    if (digit && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }

    const fullOtp = newOtp.join('');
    if (fullOtp.length === 6) {
      handleOtpVerify(fullOtp);
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpValues[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted.length === 6) {
      const newOtp = pasted.split('');
      setOtpValues(newOtp);
      setOtpError('');
      handleOtpVerify(pasted);
    }
  };

  const handleOtpVerify = async (otp: string) => {
    if (!pendingChallengeToken) return;
    setIsSubmitting(true);
    setOtpError('');

    try {
      const response = await verifyOtp(pendingChallengeToken, otp);
      if (response.success && await startAdminMfaFlow(response)) {
        return;
      }
      if (response.success && await completeAuthData(response.data)) {
        return;
      } else {
        setOtpError(response.message || t('auth.otpInvalid'));
        setOtpValues(['', '', '', '', '', '']);
        otpInputRefs.current[0]?.focus();
      }
    } catch (error: any) {
      setOtpError(error.response?.data?.message || t('auth.otpInvalid'));
      setOtpValues(['', '', '', '', '', '']);
      otpInputRefs.current[0]?.focus();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!pendingChallengeToken || otpResending || isSubmitting || otpCountdown > 0) return;
    if (isTurnstileEnabled && !turnstileToken) {
      setOtpError('Vui lòng chờ xác minh bảo mật hoàn tất trước khi gửi lại OTP.');
      return;
    }
    setOtpResending(true);
    try {
      await resendOtp(pendingChallengeToken, turnstileToken);
      setOtpCountdown(60);
      setOtpValues(['', '', '', '', '', '']);
      setOtpError('');
      setTimeout(() => otpInputRefs.current[0]?.focus(), 100);
    } catch (error: any) {
      setOtpError(error.response?.data?.message || t('auth.otpResendFailed'));
    } finally {
      resetTurnstile();
      setOtpResending(false);
    }
  };

  const handleBackToLogin = () => {
    resetTurnstile();
    setOtpStep(false);
    setPendingChallengeToken('');
    setOtpValues(['', '', '', '', '', '']);
    setOtpError('');
  };

  const handleCheckDeviceApproval = async () => {
    if (!deviceLimitData?.requestToken) return;
    setDeviceApprovalLoading(true);
    setDeviceApprovalError('');
    try {
      const response = await getDeviceLoginStatus(deviceLimitData.requestToken);
      if (response.success && response.data && await completeAuthData(response.data)) return;
      if (response.deviceLimit) {
        setDeviceLimitData(response.deviceLimit);
        setSelectedDeviceJti(response.deviceLimit.targetSessionJti || selectedDeviceJti);
      }
      setDeviceApprovalMessage(response.status === 'pending'
        ? 'Thiết bị cũ chưa duyệt yêu cầu này.'
        : response.message || 'Chưa thể đăng nhập thiết bị mới.');
    } catch (error: any) {
      setDeviceApprovalError(error.response?.data?.message || 'Không kiểm tra được trạng thái thay thiết bị.');
    } finally {
      setDeviceApprovalLoading(false);
    }
  };

  const handleApproveDeviceLogin = async () => {
    if (!deviceApprovalToken) return;
    if (!isAuthenticated) {
      setDeviceApprovalError('Vui lòng đăng nhập trên thiết bị cũ trước khi duyệt thiết bị mới.');
      return;
    }
    setDeviceApprovalLoading(true);
    setDeviceApprovalError('');
    try {
      const response = await approveDeviceLogin(deviceApprovalToken);
      setDeviceApprovalMessage(response.message || 'Đã duyệt thiết bị mới.');
      clearAuth();
      router.replace('/login');
    } catch (error: any) {
      setDeviceApprovalError(error.response?.data?.message || 'Không duyệt được thiết bị mới.');
    } finally {
      setDeviceApprovalLoading(false);
    }
  };

  const handleSendDeviceOtp = async () => {
    if (!deviceLimitData?.requestToken) return;
    if (!selectedDeviceJti) {
      setDeviceApprovalError('Vui lòng chọn thiết bị cần đăng xuất trước.');
      return;
    }
    setDeviceOtpSending(true);
    setDeviceApprovalError('');
    try {
      await selectDeviceLoginTarget(deviceLimitData.requestToken, selectedDeviceJti);
      const response = await sendDeviceReplacementOtp(deviceLimitData.requestToken);
      setDeviceOtpOpen(true);
      setDeviceOtpCountdown(response.retryAfterSeconds || 60);
      setDeviceApprovalMessage(response.message || 'Đã gửi OTP đến email tài khoản.');
    } catch (error: any) {
      setDeviceApprovalError(error.response?.data?.message || 'Không gửi được OTP thay thiết bị.');
    } finally {
      setDeviceOtpSending(false);
    }
  };

  const handleVerifyDeviceOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceLimitData?.requestToken || deviceOtp.trim().length < 6) return;
    setDeviceApprovalLoading(true);
    setDeviceApprovalError('');
    try {
      const response = await verifyDeviceReplacementOtp(deviceLimitData.requestToken, deviceOtp.trim());
      if (response.success && await completeAuthData(response.data)) return;
      setDeviceApprovalError(response.message || 'OTP không đúng.');
    } catch (error: any) {
      setDeviceApprovalError(error.response?.data?.message || 'OTP không đúng.');
    } finally {
      setDeviceApprovalLoading(false);
    }
  };

  useEffect(() => {
    if (!deviceLimitData?.requestToken || deviceOtpOpen) return;
    const timer = window.setInterval(async () => {
      try {
        const response = await getDeviceLoginStatus(deviceLimitData.requestToken);
        if (response.success && response.data) {
          window.clearInterval(timer);
          await completeAuthData(response.data);
        }
      } catch {
        // Keep the manual retry/error controls available.
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [deviceLimitData?.requestToken, deviceOtpOpen]);

  const loginInputBaseClass = 'auth-login-input w-full rounded-2xl border px-4 py-3.5 pl-12 font-semibold text-[#1f1a17] caret-[#c1121f] shadow-[0_12px_30px_rgba(90,54,24,0.08)] outline-none transition-all placeholder:font-normal placeholder:text-[#9e8c80] focus:border-[#c1121f] focus:ring-4 focus:ring-[#c1121f]/20 disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <div className="auth-login-form w-full max-w-md">
      <div className="mb-7 text-center">
        <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-gradient-to-r from-[#df1f24] to-[#f0b45a]" />
        <h1 className="text-3xl font-black tracking-tight text-[#2d2926] sm:text-4xl">Chào mừng trở lại!</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm font-semibold leading-relaxed text-[#3f352f]">
          Đăng nhập để tiếp tục hành trình chinh phục học bổng Trung Quốc
        </p>
      </div>

      {isLocked && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700 flex items-center gap-2">
          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          {format('auth.waitBeforeRetry', { minutes: Math.ceil((lockedUntil! - Date.now()) / 60000) })}
        </div>
      )}

      {/* ── OTP Step ─────────────────────────────────────────────────────── */}
      {deviceApprovalToken ? (
        <div className="space-y-5">
          <div className="text-center">
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-full border border-[#a7f3d0] bg-[#ecfdf5] mb-4 shadow-sm">
              <FiShield className="h-8 w-8 text-[#059669]" />
            </div>
            <h2 className="text-xl font-black text-[#241c17]">Duyệt thiết bị mới</h2>
            <p className="mt-1 text-sm font-medium text-[#5c4d43]">
              Nhấn duyệt trên thiết bị cũ để đăng xuất thiết bị này và cho thiết bị mới đăng nhập.
            </p>
          </div>

          {deviceApprovalMessage && (
            <div className="rounded-xl border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3 text-sm font-semibold text-[#065f46]">
              {deviceApprovalMessage}
            </div>
          )}
          {deviceApprovalError && (
            <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm font-semibold text-[#b91c1c]">
              {deviceApprovalError}
            </div>
          )}

          <button
            type="button"
            onClick={handleApproveDeviceLogin}
            disabled={deviceApprovalLoading}
            className="w-full rounded-xl bg-[#059669] px-4 py-3 font-bold text-white hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deviceApprovalLoading ? 'Đang duyệt...' : 'Duyệt thiết bị mới'}
          </button>
          <button
            type="button"
            onClick={() => {
              setDeviceApprovalToken('');
              setDeviceApprovalError('');
              setDeviceApprovalMessage('');
              if (typeof window !== 'undefined') window.history.replaceState(null, '', '/login');
            }}
            className="w-full text-sm font-semibold text-[#5c4d43] hover:text-[#bd111c] underline underline-offset-4"
          >
            Quay lại đăng nhập
          </button>
        </div>
      ) : adminMfaStep ? (
        <div className="space-y-5">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full border border-[#a7f3d0] bg-[#ecfdf5] mb-4 shadow-sm">
              <FiShield className="w-8 h-8 text-[#059669]" />
            </div>
            <h2 className="text-xl font-black text-[#241c17]">Bảo mật Admin</h2>
            <p className="text-sm font-medium text-[#5c4d43] mt-1">
              {adminMfaEmail || 'Admin'} cần xác minh bằng Microsoft Authenticator.
            </p>
          </div>

          {adminMfaStep === 'setup' && (
            <div className="space-y-4 rounded-2xl border border-[#a7f3d0] bg-[#ecfdf5] p-4">
              <div className="text-sm font-medium text-[#065f46]">
                Mở Microsoft Authenticator → bấm + → chọn tài khoản khác → quét QR.
              </div>
              {adminMfaLoading && !adminMfaSetup ? (
                <div className="h-56 rounded-xl bg-[#ffffff]/80 animate-pulse" />
              ) : adminMfaSetup ? (
                <>
                  <div className="flex justify-center rounded-2xl bg-[#ffffff] p-4 border border-[#d1fae5]">
                    <img src={adminMfaSetup.qrDataUrl} alt="Microsoft Authenticator QR" className="h-56 w-56" />
                  </div>
                  <div className="rounded-xl bg-[#ffffff] border border-[#d1fae5] p-3">
                    <p className="text-xs font-semibold text-[#5c4d43] mb-1">Mã nhập tay</p>
                    <p className="break-all font-mono text-sm font-bold text-[#1f1a17]">{adminMfaSetup.manualKey}</p>
                  </div>
                </>
              ) : null}
            </div>
          )}

          {adminMfaStep === 'backup' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4 text-sm font-medium text-[#92400e]">
                Lưu các mã dự phòng này. Mỗi mã dùng một lần khi mất điện thoại.
              </div>
              <div className="grid grid-cols-2 gap-2">
                {adminMfaBackupCodes.map(code => (
                  <div key={code} className="rounded-xl border border-[#e7dcd4] bg-[#ffffff] px-3 py-2 text-center font-mono text-sm font-bold text-[#1f1a17]">
                    {code}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={finishAdminMfaBackup}
                className="w-full rounded-xl bg-[#059669] px-4 py-3 font-bold text-white hover:bg-[#047857]"
              >
                Tôi đã lưu mã dự phòng
              </button>
            </div>
          ) : (
            <form onSubmit={handleAdminMfaSubmit} className="space-y-4">
              <div>
                <label htmlFor="adminMfaCode" className="block text-sm font-bold text-[#342a24] mb-1.5">
                  Mã 6 số hoặc mã dự phòng
                </label>
                <input
                  id="adminMfaCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={adminMfaCode}
                  onChange={e => setAdminMfaCode(e.target.value.replace(/\s/g, '').slice(0, 16))}
                  disabled={adminMfaLoading}
                  style={{ backgroundColor: '#ffffff', color: '#1f1a17', caretColor: '#059669' }}
                  className="auth-login-input w-full rounded-2xl border border-[#6ee7b7] px-4 py-3 text-center text-xl font-bold tracking-normal text-[#1f1a17] outline-none placeholder:font-normal placeholder:text-[#9e8c80] focus:border-[#059669] focus:ring-4 focus:ring-[#059669]/20"
                  placeholder="Nhập mã vào đây"
                />
              </div>

              {adminMfaError && (
                <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm font-semibold text-[#b91c1c]">
                  {adminMfaError}
                </div>
              )}

              <button
                type="submit"
                disabled={adminMfaLoading || adminMfaCode.trim().length < 6}
                className="w-full rounded-xl bg-[#059669] px-4 py-3 font-bold text-white hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {adminMfaLoading ? 'Đang xác minh...' : adminMfaStep === 'setup' ? 'Bật Authenticator' : 'Xác minh'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminMfaStep(null);
                  setAdminMfaToken('');
                  setAdminMfaCode('');
                  setAdminMfaError('');
                }}
                className="w-full text-sm font-semibold text-[#5c4d43] hover:text-[#bd111c] underline underline-offset-4"
              >
                Quay lại đăng nhập
              </button>
            </form>
          )}
        </div>
      ) : deviceLimitData ? (
        <div className="space-y-5">
          <div className="text-center">
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-full border border-[#fde68a] bg-[#fffbeb] mb-4 shadow-sm">
              <FiShield className="h-8 w-8 text-[#d97706]" />
            </div>
            <h2 className="text-xl font-black text-[#241c17]">Hết slot {deviceTypeLabel}</h2>
            <p className="mt-1 text-sm font-medium text-[#5c4d43]">
              Tài khoản đang dùng {deviceLimitData.sessions?.length || 0}/{deviceLimitData.maxDevices} slot {deviceTypeLabel}.
              Duyệt bằng thiết bị cũ hoặc xác minh email để thay thiết bị.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-bold text-[#342a24]">Chọn thiết bị cần đăng xuất</p>
            {deviceLimitData.sessions?.map(session => {
              const selected = selectedDeviceJti === session.jti;
              return (
                <button
                  key={session.jti}
                  type="button"
                  onClick={() => {
                    setSelectedDeviceJti(session.jti);
                    setDeviceOtpOpen(false);
                    setDeviceOtp('');
                    setDeviceApprovalError('');
                    setDeviceApprovalMessage('');
                  }}
                  className={`w-full rounded-xl border p-3 text-left transition ${selected
                    ? 'border-[#bd111c] bg-[#fff5f5] ring-2 ring-[#bd111c]/20'
                    : 'border-[#e7dcd4] bg-[#ffffff] hover:border-[#e5a3a7]'}`}
                >
                  <div className="flex items-start gap-3">
                    <span className={`mt-0.5 rounded-lg p-2 ${selected ? 'bg-[#bd111c] text-white' : 'bg-[#f5ebe4] text-[#5c4d43]'}`}>
                      <FiMonitor className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-[#241c17]">{getFriendlyDeviceName(session.device_info)}</span>
                      <span className="mt-1 block text-xs text-[#6f5d51]">
                        {maskIp(session.ip_address)}
                        {session.last_active ? ` · Hoạt động ${new Date(session.last_active).toLocaleString('vi-VN')}` : ''}
                      </span>
                    </span>
                    <span className={`mt-2 h-4 w-4 rounded-full border-2 ${selected ? 'border-[#bd111c] bg-[#bd111c] ring-2 ring-[#fecdd3]' : 'border-[#cfc0b5]'}`} />
                  </div>
                </button>
              );
            })}
          </div>

          {deviceApproveUrl && (
            <div className="rounded-2xl border border-[#e7dcd4] bg-[#ffffff] p-4 text-center">
              {deviceQrUrl && (
                <img src={deviceQrUrl} alt="QR duyệt thiết bị mới" className="mx-auto h-44 w-44 rounded-lg bg-[#ffffff] p-2" />
              )}
              <p className="mt-3 text-xs font-medium text-[#5c4d43]">Quét mã này trên thiết bị cũ đang đăng nhập để duyệt.</p>
            </div>
          )}

          {deviceApprovalMessage && (
            <div className="rounded-xl border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3 text-sm font-semibold text-[#065f46]">
              {deviceApprovalMessage}
            </div>
          )}
          {deviceApprovalError && (
            <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm font-semibold text-[#b91c1c]">
              {deviceApprovalError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleCheckDeviceApproval}
              disabled={deviceApprovalLoading}
              className="rounded-xl bg-[#bd111c] px-4 py-3 font-bold text-white hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deviceApprovalLoading ? 'Đang kiểm tra...' : 'Tôi đã duyệt'}
            </button>
            <button
              type="button"
              onClick={handleSendDeviceOtp}
              disabled={deviceOtpSending || !selectedDeviceJti || deviceOtpCountdown > 0}
              className="rounded-xl border border-[#dfd2c8] bg-[#ffffff] px-4 py-3 font-bold text-[#342a24] hover:bg-[#faf3ee] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deviceOtpSending
                ? 'Đang gửi...'
                : deviceOtpCountdown > 0
                  ? `Gửi lại OTP sau ${deviceOtpCountdown}s`
                  : 'Không truy cập được · Gửi OTP'}
            </button>
          </div>

          {deviceOtpOpen && (
            <form onSubmit={handleVerifyDeviceOtp} className="space-y-3 rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4">
              <label htmlFor="deviceOtp" className="block text-sm font-bold text-[#92400e]">
                OTP email
              </label>
              <input
                id="deviceOtp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={deviceOtp}
                onChange={e => setDeviceOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                style={{ backgroundColor: '#ffffff', color: '#1f1a17', caretColor: '#c1121f' }}
                className="auth-login-input w-full rounded-xl border border-[#f59e0b] px-4 py-3 text-center text-xl font-bold tracking-normal text-[#1f1a17] outline-none placeholder:font-normal placeholder:text-[#9e8c80] focus:border-[#d97706] focus:ring-4 focus:ring-[#f59e0b]/25"
                placeholder="Nhập 6 số"
              />
              <button
                type="submit"
                disabled={deviceApprovalLoading || deviceOtp.length < 6}
                className="w-full rounded-xl bg-[#d97706] px-4 py-3 font-bold text-white hover:bg-[#b45309] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deviceApprovalLoading ? 'Đang xác minh...' : 'Xác minh và đăng nhập'}
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={() => {
              setDeviceLimitData(null);
              setDeviceApprovalError('');
              setDeviceApprovalMessage('');
              setDeviceOtpOpen(false);
              setDeviceOtp('');
              setSelectedDeviceJti('');
              setDeviceOtpCountdown(0);
            }}
            className="w-full text-sm font-semibold text-[#5c4d43] hover:text-[#bd111c] underline underline-offset-4"
          >
            Quay lại đăng nhập
          </button>
        </div>
      ) : otpStep ? (
        <div className="space-y-6">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full border border-[#fecdd3] bg-[#fff1f2] mb-4 shadow-[0_8px_22px_rgba(189,17,28,0.12)]">
              <svg className="w-8 h-8 text-[#bd111c]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h2 className="text-xl font-black text-[#241c17]">{t('auth.otpTitle')}</h2>
            <p className="text-sm font-medium text-[#5c4d43] mt-1">{t('auth.otpSent')}</p>
          </div>

          {/* OTP Input */}
          <div className="flex justify-center gap-2 sm:gap-2.5" onPaste={handleOtpPaste}>
            {otpValues.map((digit, i) => (
              <input
                key={i}
                ref={el => { otpInputRefs.current[i] = el; }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                value={digit}
                onChange={e => handleOtpChange(i, e.target.value)}
                onKeyDown={e => handleOtpKeyDown(i, e)}
                disabled={isSubmitting}
                aria-label={`Mã OTP ký tự ${i + 1}`}
                style={{
                  backgroundColor: digit ? '#fff5f5' : '#ffffff',
                  color: '#1f1a17',
                  caretColor: '#c1121f',
                }}
                className={`w-11 h-12 sm:w-12 sm:h-13 text-center text-xl sm:text-2xl font-black border-2 rounded-xl shadow-[0_8px_20px_rgba(90,54,24,0.08)] transition-all outline-none focus:ring-4 focus:ring-[#c1121f]/20 focus:border-[#bd111c] ${digit ? 'border-[#bd111c]' : 'border-[#d6c7bc] hover:border-[#bd111c]/60'} ${isSubmitting ? 'opacity-50' : ''}`}
              />
            ))}
          </div>

          {otpError && (
            <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] px-4 py-3 text-sm font-semibold text-center">
              {otpError}
            </div>
          )}

          {isSubmitting && (
            <div className="flex justify-center">
              <svg className="animate-spin h-6 w-6 text-[#bd111c]" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            </div>
          )}

          <div className="text-center space-y-2.5">
            {isTurnstileEnabled && (
              <TurnstileBox
                action="otp_resend"
                disabled={otpResending || isSubmitting}
                resetKey={turnstileResetKey}
                onTokenChange={setTurnstileToken}
              />
            )}
            <p className="text-sm font-medium text-[#5c4d43]">
              {t('auth.noOtp')}{' '}
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={otpCountdown > 0 || otpResending || isSubmitting || (isTurnstileEnabled && !turnstileToken)}
                className={`font-bold transition-colors ${otpCountdown > 0 ? 'text-[#8c786a] cursor-not-allowed' : 'text-[#bd111c] hover:text-[#8d0d14] underline underline-offset-2'}`}
              >
                {otpCountdown > 0 ? format('auth.resendIn', { seconds: otpCountdown }) : otpResending ? t('auth.resending') : t('auth.resendCode')}
              </button>
            </p>
            <button
              type="button"
              onClick={handleBackToLogin}
              className="text-sm font-semibold text-[#5c4d43] hover:text-[#bd111c] underline underline-offset-4 transition-colors"
            >
              ← {t('auth.backToLogin')}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
        {successMessage && (
          <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-2xl border-2 border-[#34d399] bg-[#ecfdf5] px-4 py-3.5 text-[#065f46] shadow-sm">
            <FiShield className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-black">Thao tác thành công</p>
              <p className="mt-0.5 text-sm font-semibold leading-relaxed">{successMessage}</p>
            </div>
          </div>
        )}

        {deviceLimitNotice ? (
          <div className="rounded-2xl border border-[#fecdd3] bg-[#fff1f2] p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ffe4e6] text-[#be123c]">
                <FiShield size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-black text-[#881337]">
                  {deviceLimitNotice.title}
                </h4>
                <p className="mt-1 text-xs font-semibold leading-relaxed text-[#9f1239]">
                  {deviceLimitNotice.message}
                </p>

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <a
                    href={deviceLimitNotice.zaloUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0068ff] px-3.5 py-2 text-xs font-black text-white shadow-sm transition hover:bg-[#0055d4] active:scale-95"
                  >
                    <FiMessageCircle size={15} />
                    <span>Chat Zalo Admin ({deviceLimitNotice.phone})</span>
                  </a>
                  <a
                    href={`tel:${deviceLimitNotice.phone}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#fda4af] bg-[#ffffff] px-3 py-2 text-xs font-bold text-[#9f1239] transition hover:bg-[#fff1f2] active:scale-95"
                  >
                    <FiPhone size={13} />
                    <span>Gọi {deviceLimitNotice.phone}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        ) : errors.general ? (
          <div role="alert" aria-live="assertive" className="flex items-start gap-3 rounded-2xl border-2 border-[#f87171] bg-[#fef2f2] px-4 py-3.5 text-[#991b1b] shadow-sm">
            <FiAlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black">Không thể đăng nhập</p>
              <p className="mt-0.5 text-sm font-semibold leading-relaxed">{errors.general}</p>
            {unverifiedEmail && (
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={verificationResending || isSubmitting || (isTurnstileEnabled && !turnstileToken)}
                className="mt-3 block w-full rounded-xl bg-[#bd111c] px-3 py-2 font-black text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {verificationResending ? 'Đang gửi…' : 'Gửi lại email xác minh'}
              </button>
            )}
            </div>
          </div>
        ) : null}

        <div>
          <label htmlFor="email" className="mb-2 block text-sm font-black text-[#342a24]">{t('auth.identifier')}</label>
          <div className="relative">
            <FiUser className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#bd111c]" />
            <input
              type="text"
              id="email"
              name="email"
              autoComplete="username"
              value={formData.email}
              onChange={handleChange}
              disabled={isSubmitting || isLocked}
              className={`${loginInputBaseClass} ${errors.email ? 'border-red-500' : 'border-white/80'}`}
              placeholder={t('auth.identifierPlaceholder')}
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
              autoComplete="current-password"
              value={formData.password}
              onChange={handleChange}
              disabled={isSubmitting || isLocked}
              className={`${loginInputBaseClass} pr-12 ${errors.password ? 'border-red-500' : 'border-white/80'}`}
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
          {errors.password && <p className="mt-1.5 text-sm text-red-600">{errors.password}</p>}
        </div>

        {isTurnstileEnabled && (
          <TurnstileBox
            action="login"
            disabled={isSubmitting || isLocked || verificationResending}
            resetKey={turnstileResetKey}
            onTokenChange={setTurnstileToken}
          />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <Link href="/forgot-password" className="text-sm font-semibold text-[#bd111c] hover:text-[#8d0d14]">{t('auth.forgot')}</Link>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || isLocked || verificationResending || (isTurnstileEnabled && !turnstileToken)}
          className="group flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#df1f24] to-[#a80f14] px-4 py-3.5 font-black text-white shadow-[0_18px_34px_rgba(190,28,32,0.28)] transition-all hover:translate-y-[-1px] hover:shadow-[0_22px_42px_rgba(190,28,32,0.34)] focus:outline-none focus:ring-4 focus:ring-[#c1121f]/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {t('auth.loggingIn')}
            </span>
          ) : (
            <>
              {t('auth.login')}
              <FiArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </>
          )}
        </button>

        <SocialAuthButtons
          dividerLabel="Hoặc đăng nhập với"
          disabled={isSubmitting || isLocked}
          onGoogleAccessToken={handleGoogleAccessToken}
          onGoogleError={handleGoogleError}
          onGoogleNotConfigured={handleGoogleNotConfigured}
          onFacebookClick={handleFacebookLogin}
        />

        {isDev && (
          <div className="pt-2">
            <button
              type="button"
              onClick={handleDevLogin}
              disabled={isSubmitting || isLocked}
              className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-amber-400 bg-amber-50/80 px-4 py-2.5 text-xs font-black text-amber-900 shadow-sm transition-all hover:bg-amber-100 hover:border-amber-500 active:scale-98"
            >
              <span>⚡ [DEV LOCAL] Đăng nhập nhanh Admin (ducanhle28072003@gmail.com)</span>
            </button>
          </div>
        )}
      </form>
      )}

      {/* Terms and Privacy Links */}
      <div className="mt-6 space-y-2 border-t border-white/70 pt-5">
        <p className="text-center text-xs font-semibold leading-relaxed text-[#44372f]">
          {t('auth.loginConsentPrefix')}{' '}
          <button
            type="button"
            onClick={() => { setTermsModalType('terms'); setShowTermsModal(true); }}
            className="font-bold text-[#bd111c] hover:text-[#8d0d14] hover:underline"
          >
            {t('auth.terms')}
          </button>
          {' '}{t('auth.and')}{' '}
          <button
            type="button"
            onClick={() => { setTermsModalType('privacy'); setShowTermsModal(true); }}
            className="font-bold text-[#bd111c] hover:text-[#8d0d14] hover:underline"
          >
            {t('auth.privacy')}
          </button>
          {/^[.,。]/.test(t('auth.consentSuffix').trim()) ? t('auth.consentSuffix').trim() : ` ${t('auth.consentSuffix').trim()}`}
        </p>
      </div>

      <p className="mt-6 text-center text-sm font-semibold text-[#44372f]">
        Chưa có tài khoản? <Link href="/register" className="font-black text-[#bd111c] hover:text-[#8d0d14]">{t('auth.registerNow')}</Link>
      </p>

      <TermsModal isOpen={showTermsModal} onClose={() => setShowTermsModal(false)} type={termsModalType} />
    </div>
  );
}
