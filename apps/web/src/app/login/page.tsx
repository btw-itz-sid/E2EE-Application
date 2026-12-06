'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { generateDeviceKeys } from '@cipherchat/crypto';
import { CipherChatLogo } from '@/components/Logo';
import { CryptoWarningBanner } from '@/components/CryptoWarningBanner';
import { apiFetch } from '@/lib/api';
import {
  getOrCreateDeviceFingerprint,
  loadUserDeviceKeys,
  saveUserDeviceKeys,
} from '@/lib/keyStore';
import { useAppStore, type ActivePublicKey, type AuthUser } from '@/stores/useAppStore';

export default function LoginPage() {
  const router = useRouter();
  const setAuthSession = useAppStore((s) => s.setAuthSession);
  const pushToast = useAppStore((s) => s.pushToast);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2FA, setNeeds2FA] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const deviceFingerprint = await getOrCreateDeviceFingerprint();
      const deviceName =
        typeof navigator !== 'undefined' ? navigator.platform || 'Web Browser' : 'Web Browser';

      // Generate fresh device keys in case this browser has no existing key pair yet
      const candidateKeys = await generateDeviceKeys();

      const res = await apiFetch<{
        requiresTwoFactor?: boolean;
        user: AuthUser;
        device: { id: string };
        publicKey: ActivePublicKey | null;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          deviceName,
          deviceFingerprint,
          ...(needs2FA && totpCode ? { totpCode } : {}),
          ecdhPublicJwk: candidateKeys.ecdhPublicJwk,
          ecdsaPublicJwk: candidateKeys.ecdsaPublicJwk,
        }),
      });

      if (res.requiresTwoFactor) {
        setNeeds2FA(true);
        setLoading(false);
        return;
      }

      // If IndexedDB already holds this user's matching device keys, preserve them; else store newly registered device keys
      let activeKeys = await loadUserDeviceKeys(res.user.id);
      if (!activeKeys || activeKeys.fingerprint !== res.publicKey?.fingerprint) {
        await saveUserDeviceKeys(res.user.id, candidateKeys);
        activeKeys = {
          userId: res.user.id,
          ...candidateKeys,
        };
      }

      setAuthSession({
        user: res.user,
        deviceId: res.device.id,
        publicKey: res.publicKey,
        deviceKeys: {
          ecdhPrivateKey: activeKeys.ecdhPrivateKey,
          ecdsaPrivateKey: activeKeys.ecdsaPrivateKey,
          ecdhPublicJwk: activeKeys.ecdhPublicJwk,
          ecdsaPublicJwk: activeKeys.ecdsaPublicJwk,
          fingerprint: activeKeys.fingerprint,
        },
      });

      pushToast(`Signed in as @${res.user.username}`, 'success');
      router.push('/chat');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex">
            <CipherChatLogo size={40} showWordmark />
          </Link>
          <h1 className="text-xl font-bold tracking-tight pt-2">Sign in to CipherChat</h1>
          <p className="text-xs text-[var(--cc-text-muted)]">
            Session cookies are HTTP-only; device private keys stay in IndexedDB.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="cc-card rounded-2xl p-6 space-y-4 shadow-xl">
          <div>
            <label className="block text-xs font-medium mb-1.5">Email or Username</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="alice@cipherchat.demo or alice_demo"
              className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium">Password</label>
              <Link href="/forgot-password" className="text-[11px] text-emerald-500 hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--cc-text-muted)] cursor-pointer"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {needs2FA && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <KeyRound className="w-3.5 h-3.5" />
                Two-Factor Authentication Code
              </label>
              <input
                type="text"
                required
                maxLength={6}
                pattern="\d{6}"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="6-digit authenticator code"
                className="w-full px-3 py-2 rounded-lg cc-card text-sm font-mono tracking-widest focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            {loading ? 'Authenticating...' : needs2FA ? 'Verify 2FA & Sign In' : 'Sign In'}
          </button>

          <p className="text-center text-xs text-[var(--cc-text-muted)]">
            New to CipherChat?{' '}
            <Link href="/register" className="text-emerald-500 font-semibold hover:underline">
              Create an account
            </Link>
          </p>
        </form>

        <CryptoWarningBanner compact />
      </div>
    </div>
  );
}
