'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  KeyRound,
  Laptop,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { CryptoWarningBanner } from '@/components/CryptoWarningBanner';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function SecurityCenterPage() {
  const user = useAppStore((s) => s.user);
  const deviceKeys = useAppStore((s) => s.deviceKeys);
  const updateUser = useAppStore((s) => s.updateUser);
  const pushToast = useAppStore((s) => s.pushToast);

  const [totpSetup, setTotpSetup] = useState<{ otpauthUrl: string; manualSecret: string } | null>(
    null
  );
  const [totpCode, setTotpCode] = useState('');

  const { data, refetch } = useQuery({
    queryKey: ['security-overview'],
    queryFn: () =>
      apiFetch<{
        user: {
          emailVerified: boolean;
          twoFactorEnabled: boolean;
          lastSeenVisibility: string;
          readReceiptsEnabled: boolean;
        };
        currentDeviceId: string;
        currentSessionId: string;
        devices: Array<{ id: string; deviceName: string; fingerprint: string; lastActiveAt: string }>;
        publicKeys: Array<{
          id: string;
          fingerprint: string;
          keyVersion: number;
          isActive: boolean;
          createdAt: string;
        }>;
        sessions: Array<{
          id: string;
          ipAddress: string | null;
          userAgent: string | null;
          lastUsedAt: string;
          device: { deviceName: string } | null;
        }>;
        verificationSummary: {
          verifiedCount: number;
          unverifiedCount: number;
          keyChangedAlerts: Array<{
            peerId: string;
            username: string;
            displayName: string;
            expectedFingerprint: string;
            currentFingerprint: string | null;
          }>;
        };
        recentEvents: Array<{
          id: string;
          eventType: string;
          severity: string;
          createdAt: string;
        }>;
      }>('/security/overview'),
    enabled: Boolean(user),
  });

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold">Security Center</h1>
              <p className="text-xs text-[var(--cc-text-muted)]">
                Accurate verification state, key fingerprints, active sessions, and 2FA controls.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Link href="/verify" className="px-3.5 py-2 rounded-xl cc-card text-xs font-semibold">
              Verify Contacts
            </Link>
            <Link
              href="/settings/privacy"
              className="px-3.5 py-2 rounded-xl cc-card text-xs font-semibold"
            >
              Privacy Preferences
            </Link>
          </div>
        </div>

        <CryptoWarningBanner />

        {/* Key Change Alerts */}
        {(data?.verificationSummary.keyChangedAlerts.length ?? 0) > 0 && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs text-rose-300">
            <p className="font-semibold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              Public Key Change Alerts
            </p>
            {data!.verificationSummary.keyChangedAlerts.map((alert) => (
              <div key={alert.peerId} className="font-mono text-[11px]">
                @{alert.username}: expected {alert.expectedFingerprint.slice(0, 12)}…, current{' '}
                {alert.currentFingerprint?.slice(0, 12) ?? 'none'}…
              </div>
            ))}
          </div>
        )}

        {/* Verification & Device Overview */}
        <div className="grid md:grid-cols-3 gap-4 text-xs">
          <div className="cc-card rounded-2xl p-5 space-y-2">
            <p className="text-[var(--cc-text-muted)] font-medium">Current Device Fingerprint</p>
            <p className="font-mono text-sm text-emerald-500 break-all">
              {deviceKeys?.fingerprint || 'No local key loaded'}
            </p>
            <p className="text-[11px] text-[var(--cc-text-muted)]">
              IndexedDB non-extractable Web Crypto handles:{' '}
              <strong>{deviceKeys ? 'Active' : 'Missing'}</strong>
            </p>
          </div>

          <div className="cc-card rounded-2xl p-5 space-y-2">
            <p className="text-[var(--cc-text-muted)] font-medium">Contact Key Verification</p>
            <div className="flex items-center gap-4 pt-1">
              <div>
                <p className="text-lg font-bold text-emerald-500">
                  {data?.verificationSummary.verifiedCount ?? 0}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">Verified</p>
              </div>
              <div>
                <p className="text-lg font-bold text-amber-500">
                  {data?.verificationSummary.unverifiedCount ?? 0}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">Unverified</p>
              </div>
            </div>
          </div>

          <div className="cc-card rounded-2xl p-5 space-y-2.5">
            <p className="text-[var(--cc-text-muted)] font-medium">Two-Factor Auth (TOTP)</p>
            <p className="text-sm font-semibold flex items-center gap-1.5">
              {data?.user.twoFactorEnabled ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Enabled
                </>
              ) : (
                'Not Enabled'
              )}
            </p>
            {data?.user.twoFactorEnabled ? (
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/auth/2fa/disable', { method: 'POST' });
                  updateUser({ twoFactorEnabled: false });
                  refetch();
                  pushToast('2FA disabled', 'info');
                }}
                className="px-3 py-1.5 rounded-lg cc-muted text-rose-400 font-semibold cursor-pointer"
              >
                Disable 2FA
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  const res = await apiFetch<{ otpauthUrl: string; manualSecret: string }>(
                    '/auth/2fa/setup',
                    { method: 'POST' }
                  );
                  setTotpSetup(res);
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
              >
                Setup 2FA
              </button>
            )}
          </div>
        </div>

        {/* 2FA Setup Panel */}
        {totpSetup && (
          <div className="cc-card rounded-2xl p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold">Complete 2FA Setup</h2>
            <p className="text-[var(--cc-text-muted)]">
              Add this manual TOTP secret to Google Authenticator / Authy, then enter the 6-digit
              code below:
            </p>
            <div className="p-3 rounded-xl cc-muted font-mono break-all text-emerald-500">
              {totpSetup.manualSecret}
            </div>
            <div className="flex gap-2 max-w-xs">
              <input
                type="text"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                className="flex-1 px-3 py-2 rounded-xl cc-muted border border-[var(--cc-border)] font-mono"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch('/auth/2fa/enable', {
                      method: 'POST',
                      body: JSON.stringify({ code: totpCode }),
                    });
                    updateUser({ twoFactorEnabled: true });
                    setTotpSetup(null);
                    setTotpCode('');
                    refetch();
                    pushToast('Two-Factor Authentication enabled', 'success');
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : 'Invalid code', 'error');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold cursor-pointer"
              >
                Verify
              </button>
            </div>
          </div>
        )}

        {/* Active Sessions & Public Keys */}
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="cc-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Laptop className="w-4 h-4 text-emerald-500" />
                Active Sessions ({data?.sessions.length ?? 0})
              </h2>
              <Link href="/sessions" className="text-emerald-500 hover:underline">
                Manage all
              </Link>
            </div>
            {(data?.sessions ?? []).map((s) => (
              <div key={s.id} className="p-3 rounded-xl cc-muted flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">
                    {s.device?.deviceName || 'Web Session'}{' '}
                    {s.id === data?.currentSessionId && (
                      <span className="text-emerald-500">(Current)</span>
                    )}
                  </p>
                  <p className="text-[11px] text-[var(--cc-text-muted)] truncate">
                    {s.ipAddress || 'local'} · {new Date(s.lastUsedAt).toLocaleString()}
                  </p>
                </div>
                {s.id !== data?.currentSessionId && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/sessions/${s.id}`, { method: 'DELETE' });
                      refetch();
                      pushToast('Session revoked', 'info');
                    }}
                    className="p-1.5 rounded-lg cc-card text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="cc-card rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-teal-500" />
              Registered Public Keys
            </h2>
            {(data?.publicKeys ?? []).map((k) => (
              <div key={k.id} className="p-3 rounded-xl cc-muted space-y-1 font-mono text-[11px]">
                <div className="flex items-center justify-between">
                  <span>Version #{k.keyVersion}</span>
                  <span className={k.isActive ? 'text-emerald-500' : 'text-slate-400'}>
                    {k.isActive ? 'ACTIVE' : 'REVOKED'}
                  </span>
                </div>
                <p className="text-[var(--cc-text-muted)] break-all">{k.fingerprint}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Security Recommendations & Recent Activity */}
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="cc-card rounded-2xl p-5 space-y-2.5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              Security Recommendations
            </h2>
            <ul className="space-y-2 text-[var(--cc-text-muted)] list-disc list-inside">
              {!data?.user.twoFactorEnabled && (
                <li>Enable TOTP Two-Factor Authentication to protect against password theft.</li>
              )}
              {(data?.verificationSummary.unverifiedCount ?? 0) > 0 && (
                <li>Verify Safety Numbers out-of-band with your unverified contacts.</li>
              )}
              <li>Avoid clearing browser IndexedDB storage if you need access to old messages.</li>
              <li>Revoke unused device sessions regularly from the Sessions page.</li>
            </ul>
          </div>

          <div className="cc-card rounded-2xl p-5 space-y-2.5">
            <h2 className="text-sm font-semibold">Recent Security Activity</h2>
            <div className="max-h-48 overflow-y-auto space-y-2">
              {(data?.recentEvents ?? []).map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-xl cc-muted flex justify-between gap-2">
                  <span className="font-mono">{ev.eventType}</span>
                  <span className="text-[11px] text-[var(--cc-text-muted)]">
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
