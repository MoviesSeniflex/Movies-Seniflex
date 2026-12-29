import React, { useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { signInOwnerWithGoogle } from '../../lib/firebase';
import { adminApi, setAdminToken } from '../../services/adminApi';
import { AdminSessionUser } from '../../types/admin';

interface AdminAuthScreenProps {
  siteName: string;
  onAuthenticated: (admin: AdminSessionUser) => void;
  onBackToStorefront: () => void;
}

const GoogleLogoIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44A11.97 11.97 0 0 0 12 0 12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
    />
  </svg>
);

export const AdminAuthScreen: React.FC<AdminAuthScreenProps> = ({
  siteName,
  onAuthenticated,
  onBackToStorefront,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleBusy(true);
    try {
      const user = await signInOwnerWithGoogle();
      const idToken = await user.getIdToken(true);
      const res = await adminApi.loginWithGoogle(idToken);
      if (!res.token || !res.admin) {
        setError('Google sign-in response incomplete.');
        return;
      }
      setAdminToken(res.token);
      onAuthenticated(res.admin);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Google sign-in popup was closed.');
      } else {
        setError(msg);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await adminApi.login({
        email: email.trim(),
        password,
      });

      if (!res.token || !res.admin) {
        setError('Authentication response incomplete.');
        return;
      }

      setAdminToken(res.token);
      onAuthenticated(res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0e131f] text-[#f8fafc] flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-md mx-auto space-y-6">
        <button
          type="button"
          onClick={onBackToStorefront}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#94a3b8] hover:text-[#f8fafc] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to {siteName}</span>
        </button>

        <div className="rounded-xl bg-[#131a29] border border-white/10 p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#14b8a6]/15 border border-[#14b8a6]/30 flex items-center justify-center text-[#14b8a6] shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-[#f8fafc]">
                Admin Console Sign In
              </h1>
              <p className="text-xs text-[#94a3b8]">
                Sign in with Google for automatic live cloud sync across all URLs.
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs font-medium text-red-300"
            >
              {error}
            </div>
          )}

          {/* Direct Google Sign-In / Sign-Up (Auto-Connects Cloud Sync) */}
          <button
            type="button"
            disabled={googleBusy || submitting}
            onClick={handleGoogleSignIn}
            className="w-full py-2.5 px-4 rounded-lg bg-white hover:bg-slate-100 text-[#0e131f] font-bold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
          >
            <GoogleLogoIcon />
            <span>{googleBusy ? 'Signing in with Google...' : 'Continue with Google'}</span>
          </button>

          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-white/10" />
            <span className="shrink-0 mx-3 text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
              Or sign in with email
            </span>
            <div className="flex-grow border-t border-white/10" />
          </div>

          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-auth-email" className="block text-xs font-semibold text-[#cbd5e1]">
                Admin Email
              </label>
              <input
                id="admin-auth-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aronoroy50255@gmail.com"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3.5 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-auth-password" className="block text-xs font-semibold text-[#cbd5e1]">
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-auth-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] pl-3.5 pr-9 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none"
                />
                <Lock className="w-4 h-4 text-[#64748b] absolute right-3 top-3" aria-hidden="true" />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || googleBusy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#14b8a6] hover:brightness-110 text-[#0e131f] font-bold text-sm transition-all cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <p className="text-[11px] text-[#64748b] leading-relaxed border-t border-white/10 pt-3">
            Owner-only protected area. Google Sign-In automatically links Cloud Sync so changes update AI Studio Preview and the live website immediately.
          </p>
        </div>
      </div>
    </div>
  );
};
