'use client';

import { useEffect, useState } from 'react';
import { useGoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { FaFacebookF } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { getGoogleOAuthClientId, isGoogleOAuthConfigured } from '@/lib/utils/googleOAuth';

interface SocialAuthButtonsProps {
  dividerLabel: string;
  disabled?: boolean;
  onGoogleAccessToken: (accessToken: string) => void;
  onGoogleError: (errorDetails?: { type?: string; message?: string }) => void;
  onGoogleNotConfigured: () => void;
  onFacebookClick: () => void;
  onBeforeSocialAuth?: () => boolean;
}

function GoogleButton({ disabled, onGoogleAccessToken, onGoogleError, onBeforeSocialAuth }: SocialAuthButtonsProps) {
  const googleLogin = useGoogleLogin({
    onSuccess: (tokenResponse) => {
      if (tokenResponse.access_token) {
        onGoogleAccessToken(tokenResponse.access_token);
      } else {
        onGoogleError();
      }
    },
    onError: (errorResponse) => {
      onGoogleError(errorResponse ? { type: errorResponse.error, message: errorResponse.error_description } : undefined);
    },
    onNonOAuthError: (nonOAuthError) => {
      onGoogleError(nonOAuthError ? { type: nonOAuthError.type, message: (nonOAuthError as any).message } : undefined);
    },
    prompt: 'select_account',
  });

  const handleGoogleClick = () => {
    if (disabled) return;
    if (onBeforeSocialAuth && !onBeforeSocialAuth()) return;
    googleLogin();
  };

  return (
    <button type="button" onClick={handleGoogleClick} disabled={disabled} className={buttonClass}>
      <FcGoogle className="h-5 w-5 shrink-0" />
      <span className="truncate">Google</span>
    </button>
  );
}

const buttonClass =
    'relative flex h-11 w-full min-w-0 items-center justify-center gap-2 rounded-xl border border-[#d8bfa8] bg-white/[0.92] px-3 text-sm font-bold text-[#2d2926] shadow-sm transition-colors hover:border-[#bd8f68] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50';

export default function SocialAuthButtons(props: SocialAuthButtonsProps) {
  const { dividerLabel, disabled, onBeforeSocialAuth, onFacebookClick } = props;
  const [config, setConfig] = useState<{ googleClientId?: string; facebookEnabled?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/oauth-config', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(body => { if (!controller.signal.aborted) setConfig(body?.data); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const localId = getGoogleOAuthClientId();
  const clientId = isGoogleOAuthConfigured(localId) ? localId : config?.googleClientId?.trim() || '';
  const googleEnabled = isGoogleOAuthConfigured(clientId);
  const facebookEnabled = config?.facebookEnabled === true;
  if (!googleEnabled && !facebookEnabled) return null;

  return (
    <div className="space-y-4">
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[#c8a884]" />
        </div>
        <div className="relative flex justify-center text-sm">
          <span className="px-3 font-bold text-[#3f352f]" style={{ backgroundColor: 'rgba(255, 247, 239, 0.94)' }}>{dividerLabel}</span>
        </div>
      </div>

      <div className={googleEnabled && facebookEnabled ? "grid grid-cols-2 gap-3" : "grid grid-cols-1"}>
        {googleEnabled && (
          <GoogleOAuthProvider clientId={clientId}>
            <GoogleButton {...props} />
          </GoogleOAuthProvider>
        )}

        {facebookEnabled && <button
          type="button"
          onClick={() => {
            if (onBeforeSocialAuth && !onBeforeSocialAuth()) return;
            onFacebookClick();
          }}
          disabled={disabled}
          className={buttonClass}
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white">
            <FaFacebookF className="h-3 w-3" />
          </span>
          <span className="truncate">Facebook</span>
        </button>}
      </div>
    </div>
  );
}
