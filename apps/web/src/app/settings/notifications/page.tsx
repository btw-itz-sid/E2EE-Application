'use client';

import { useQuery } from '@tanstack/react-query';
import { Bell, Check } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function NotificationsPage() {
  const { data, refetch } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{
        notifications: Array<{
          id: string;
          type: string;
          title: string;
          body: string;
          readAt: string | null;
          createdAt: string;
        }>;
      }>('/notifications'),
  });

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Notifications</h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Contact requests, group updates, and security alerts.
            </p>
          </div>
        </div>

        <div className="cc-card rounded-2xl p-5 space-y-3">
          {(data?.notifications.length ?? 0) === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)] text-center py-8">
              No notifications yet.
            </p>
          ) : (
            data!.notifications.map((n) => (
              <div
                key={n.id}
                className="p-3.5 rounded-xl cc-muted flex items-start justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-semibold">{n.title}</p>
                  <p className="text-[var(--cc-text-muted)] mt-0.5">{n.body}</p>
                  <p className="text-[10px] text-[var(--cc-text-muted)] mt-1">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
                {!n.readAt && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/notifications/${n.id}/read`, { method: 'POST' });
                      refetch();
                    }}
                    className="px-2.5 py-1 rounded-lg cc-card inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3 h-3 text-emerald-500" />
                    Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
