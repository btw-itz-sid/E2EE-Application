'use client';

import { useQuery } from '@tanstack/react-query';
import { Laptop, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function SessionsPage() {
  const pushToast = useAppStore((s) => s.pushToast);

  const { data, refetch } = useQuery({
    queryKey: ['sessions-page'],
    queryFn: () =>
      apiFetch<{
        currentSessionId: string;
        sessions: Array<{
          id: string;
          ipAddress: string | null;
          userAgent: string | null;
          createdAt: string;
          lastUsedAt: string;
          expiresAt: string;
          device: { deviceName: string; fingerprint: string } | null;
        }>;
      }>('/sessions'),
  });

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <Laptop className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Active Sessions</h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Inspect and revoke active refresh-token sessions across your devices.
            </p>
          </div>
        </div>

        <div className="cc-card rounded-2xl p-5 space-y-3 text-xs">
          {(data?.sessions ?? []).map((s) => (
            <div
              key={s.id}
              className="p-4 rounded-xl cc-muted flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <p className="font-semibold text-sm">
                  {s.device?.deviceName || 'Web Session'}{' '}
                  {s.id === data?.currentSessionId && (
                    <span className="ml-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px]">
                      Current Session
                    </span>
                  )}
                </p>
                <p className="text-[var(--cc-text-muted)]">
                  IP: {s.ipAddress || 'unknown'} · Last active:{' '}
                  {new Date(s.lastUsedAt).toLocaleString()}
                </p>
                <p className="font-mono text-[10px] text-[var(--cc-text-muted)]">
                  Device FP: {s.device?.fingerprint || 'n/a'}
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
                  className="px-3.5 py-2 rounded-xl cc-card text-rose-400 font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Revoke Session
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
