'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, Database, Flag, Lock, ShieldAlert, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function AdminDashboardPage() {
  const user = useAppStore((s) => s.user);
  const pushToast = useAppStore((s) => s.pushToast);

  const { data: overview, refetch: refetchOverview } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalUsers: number;
          activeUsers24h: number;
          onlineNow: number;
          totalConversations: number;
          groupCount: number;
          encryptedMessages: number;
          encryptedAttachments: number;
          failedAuth24h: number;
          openReports: number;
          storageBytes: number;
        };
        health: {
          database: string;
          redisMode: string;
          redisConnected: boolean;
          storageMode: string;
          zeroKnowledgeAdminGuarantee: string;
        };
      }>('/admin/overview'),
    enabled: user?.role === 'ADMIN',
  });

  const { data: usersData, refetch: refetchUsers } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () =>
      apiFetch<{
        users: Array<{
          id: string;
          email: string;
          username: string;
          displayName: string;
          role: 'USER' | 'ADMIN';
          isSuspended: boolean;
          failedLoginAttempts: number;
          _count: { sentMessages: number; devices: number };
        }>;
      }>('/admin/users'),
    enabled: user?.role === 'ADMIN',
  });

  const { data: reportsData, refetch: refetchReports } = useQuery({
    queryKey: ['admin-reports'],
    queryFn: () =>
      apiFetch<{
        reports: Array<{
          id: string;
          reason: string;
          disclosedPlaintext: string | null;
          status: string;
          reporter: { username: string };
          reportedUser: { username: string };
        }>;
      }>('/admin/reports'),
    enabled: user?.role === 'ADMIN',
  });

  const { data: logsData } = useQuery({
    queryKey: ['admin-logs'],
    queryFn: () =>
      apiFetch<{
        auditLogs: Array<{ id: string; action: string; createdAt: string; actor: { username: string } | null }>;
        securityEvents: Array<{ id: string; eventType: string; severity: string; createdAt: string }>;
      }>('/admin/audit-logs'),
    enabled: user?.role === 'ADMIN',
  });

  if (user?.role !== 'ADMIN') {
    return (
      <AppShell>
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <ShieldAlert className="w-10 h-10 text-rose-500 mb-3" />
          <h1 className="text-lg font-bold">Administrator Access Required</h1>
          <p className="text-xs text-[var(--cc-text-muted)] mt-1">
            This dashboard is protected by role-based access control (ADMIN role only).
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">Zero-Knowledge Admin Dashboard</h1>
            <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
              {overview?.health.zeroKnowledgeAdminGuarantee ||
                'Administrators cannot view private keys or decrypted conversations.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-500 text-xs font-semibold">
            <Lock className="w-3.5 h-3.5" />
            Ciphertext-Blind Moderation
          </span>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <MetricCard label="Registered Users" value={overview?.metrics.totalUsers ?? 0} icon={<Users className="w-4 h-4 text-emerald-500" />} />
          <MetricCard label="Active (24h)" value={overview?.metrics.activeUsers24h ?? 0} icon={<Activity className="w-4 h-4 text-teal-500" />} />
          <MetricCard label="Encrypted Messages" value={overview?.metrics.encryptedMessages ?? 0} icon={<Lock className="w-4 h-4 text-emerald-500" />} />
          <MetricCard label="Failed Logins (24h)" value={overview?.metrics.failedAuth24h ?? 0} icon={<ShieldAlert className="w-4 h-4 text-amber-500" />} />
          <MetricCard label="Conversations" value={overview?.metrics.totalConversations ?? 0} icon={<Database className="w-4 h-4 text-teal-500" />} />
          <MetricCard label="Encrypted Groups" value={overview?.metrics.groupCount ?? 0} icon={<Users className="w-4 h-4 text-emerald-500" />} />
          <MetricCard label="Encrypted Blobs" value={overview?.metrics.encryptedAttachments ?? 0} icon={<Database className="w-4 h-4 text-teal-500" />} />
          <MetricCard label="Open Reports" value={overview?.metrics.openReports ?? 0} icon={<Flag className="w-4 h-4 text-rose-500" />} />
        </div>

        {/* Server Health */}
        <div className="cc-card rounded-2xl p-4 flex flex-wrap gap-4 text-xs">
          <span>
            DB: <strong className="font-mono">{overview?.health.database}</strong>
          </span>
          <span>
            Cache: <strong className="font-mono">{overview?.health.redisMode}</strong> (
            {overview?.health.redisConnected ? 'healthy' : 'offline'})
          </span>
          <span>
            Storage: <strong className="font-mono">{overview?.health.storageMode}</strong> (
            {overview?.metrics.storageBytes ?? 0} bytes)
          </span>
        </div>

        {/* User Account Management */}
        <section className="cc-card rounded-2xl p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold">User Account Management</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-[var(--cc-text-muted)] border-b border-[var(--cc-border)]">
                <tr>
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Msgs</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cc-border)]">
                {(usersData?.users ?? []).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold">{u.displayName}</p>
                      <p className="text-[11px] text-[var(--cc-text-muted)]">@{u.username}</p>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{u.role}</td>
                    <td className="py-2.5 pr-3">{u._count.sentMessages}</td>
                    <td className="py-2.5 pr-3">
                      {u.isSuspended ? (
                        <span className="text-rose-400 font-semibold">Suspended</span>
                      ) : (
                        <span className="text-emerald-500">Active</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      {u.id !== user.id && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/admin/users/${u.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isSuspended: !u.isSuspended }),
                            });
                            refetchUsers();
                            refetchOverview();
                            pushToast('User status updated', 'info');
                          }}
                          className="px-2.5 py-1 rounded-lg cc-muted font-semibold cursor-pointer"
                        >
                          {u.isSuspended ? 'Unsuspend' : 'Suspend'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Abuse Reports & Audit Logs */}
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <section className="cc-card rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold">Abuse Reports</h2>
            {(reportsData?.reports ?? []).length === 0 ? (
              <p className="text-[var(--cc-text-muted)]">No abuse reports submitted.</p>
            ) : (
              reportsData!.reports.map((r) => (
                <div key={r.id} className="p-3 rounded-xl cc-muted space-y-1.5">
                  <div className="flex justify-between">
                    <span className="font-semibold">
                      @{r.reporter.username} reported @{r.reportedUser.username}
                    </span>
                    <span className="font-mono text-[10px]">{r.status}</span>
                  </div>
                  <p className="text-[var(--cc-text-muted)]">{r.reason}</p>
                  {r.disclosedPlaintext && (
                    <div className="p-2 rounded-lg cc-card text-[11px]">
                      <strong>User-Disclosed Content:</strong> {r.disclosedPlaintext}
                    </div>
                  )}
                  {r.status === 'OPEN' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/admin/reports/${r.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'RESOLVED' }),
                        });
                        refetchReports();
                        refetchOverview();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))
            )}
          </section>

          <section className="cc-card rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold">Audit &amp; Security Events</h2>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {(logsData?.auditLogs ?? []).map((log) => (
                <div key={log.id} className="p-2.5 rounded-xl cc-muted flex justify-between">
                  <span className="font-mono">{log.action}</span>
                  <span className="text-[var(--cc-text-muted)]">
                    @{log.actor?.username || 'system'}
                  </span>
                </div>
              ))}
              {(logsData?.securityEvents ?? []).slice(0, 10).map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-xl cc-muted flex justify-between">
                  <span className="font-mono">{ev.eventType}</span>
                  <span className="text-[var(--cc-text-muted)]">{ev.severity}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function MetricCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="cc-card rounded-2xl p-4 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[var(--cc-text-muted)]">{label}</span>
        {icon}
      </div>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );
}
