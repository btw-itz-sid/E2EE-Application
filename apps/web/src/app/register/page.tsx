'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { generateDeviceKeys } from '@cipherchat/crypto';
import { CipherChatLogo } from '@/components/Logo';
import { CryptoWarningBanner } from '@/components/CryptoWarningBanner';
import { apiFetch } from '@/lib/api';
import { getOrCreateDeviceFingerprint, saveUserDeviceKeys } from '@/lib/keyStore';
import { useAppStore, type ActivePublicKey, type AuthUser } from '@/stores/useAppStore';

export default function RegisterPage() {
  const router = useRouter();
  const setAuthSession = useAppStore((s) => s.setAuthSession);
  const pushToast = useAppStore((s) => s.pushToast);

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [stepMsg, setStepMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      setStepMsg('Generating ECDH & ECDSA P-256 device keys in browser...');
      const [deviceKeys, deviceFingerprint] = await Promise.all([
        generateDeviceKeys(),
        getOrCreateDeviceFingerprint(),
      ]);

      const deviceName =
        typeof navigator !== 'undefined' ? navigator.platform || 'Web Browser' : 'Web Browser';

      setStepMsg('Registering account and uploading public keys only...');
      const res = await apiFetch<{
        user: AuthUser;
        device: { id: string };
        publicKey: ActivePublicKey;
        devEmailVerifyToken?: string;
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          username: username.trim(),
          displayName: displayName.trim(),
          password,
          deviceName,
          deviceFingerprint,
          ecdhPublicJwk: deviceKeys.ecdhPublicJwk,
          ecdsaPublicJwk: deviceKeys.ecdsaPublicJwk,
        }),
      });

      await saveUserDeviceKeys(res.user.id, deviceKeys);

      // Automatically verify email in dev demo if devEmailVerifyToken was returned, or notify user
      if (res.devEmailVerifyToken) {
        await apiFetch('/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ token: res.devEmailVerifyToken }),
        }).catch(() => {});
      }

      setAuthSession({
        user: { ...res.user, emailVerified: Boolean(res.devEmailVerifyToken || res.user.emailVerified) },
        deviceId: res.device.id,
        publicKey: res.publicKey,
        deviceKeys,
      });

      pushToast('Account created & device keys stored in IndexedDB', 'success');
      router.push('/chat');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
      setStepMsg('');
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex">
            <CipherChatLogo size={40} showWordmark />
          </Link>
          <h1 className="text-xl font-bold tracking-tight pt-2">Create your encrypted account</h1>
          <p className="text-xs text-[var(--cc-text-muted)]">
            Private keys are generated locally and never transmitted to the server.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="cc-card rounded-2xl p-6 space-y-4 shadow-xl">
          <div>
            <label className="block text-xs font-medium mb-1.5">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alice@university.edu"
              className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">Username</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={24}
                pattern="[a-zA-Z0-9_.\-]{3,24}"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="alice_cs"
                className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5">Display Name</label>
              <input
                type="text"
                required
                maxLength={50}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alice Chen"
                className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Password (min 8 chars)</label>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Use a strong passphrase"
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

          <div className="p-3 rounded-xl cc-muted text-[11px] text-[var(--cc-text-muted)] space-y-1">
            <p className="flex items-center gap-1.5 font-medium text-emerald-500">
              <KeyRound className="w-3.5 h-3.5" />
              Client-Side Key Generation
            </p>
            <p>
              ECDH P-256 + ECDSA P-256 key pairs will be created in your browser&apos;s Web Crypto
              subsystem and stored non-extractably in IndexedDB.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading && stepMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 animate-pulse shrink-0" />
              <span>{stepMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            {loading ? 'Generating Keys...' : 'Generate Keys & Create Account'}
          </button>

          <p className="text-center text-xs text-[var(--cc-text-muted)]">
            Already registered?{' '}
            <Link href="/login" className="text-emerald-500 font-semibold hover:underline">
              Sign in
            </Link>
          </p>
        </form>

        <CryptoWarningBanner />
      </div>
    </div>
  );
}
