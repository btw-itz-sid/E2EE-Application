'use client';

import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, LogOut, MessageSquare, UsersRound } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function GroupsPage() {
  const router = useRouter();
  const setSelectedConversationId = useAppStore((s) => s.setSelectedConversationId);
  const pushToast = useAppStore((s) => s.pushToast);

  const { data, refetch } = useQuery({
    queryKey: ['groups-list'],
    queryFn: () =>
      apiFetch<{
        conversations: Array<{
          id: string;
          type: 'DIRECT' | 'GROUP';
          name: string | null;
          description: string | null;
          currentKeyEpoch: number;
          myRole: 'ADMIN' | 'MEMBER';
          members: Array<{ userId: string; role: string; user: { displayName: string; username: string } }>;
        }>;
      }>('/conversations'),
  });

  const groups = (data?.conversations ?? []).filter((c) => c.type === 'GROUP');

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">Encrypted Groups</h1>
            <p className="text-xs text-[var(--cc-text-muted)] mt-1">
              Group messages use shared AES-256-GCM epoch keys distributed pairwise via ECDH. Keys
              rotate automatically when members are removed.
            </p>
          </div>
          <button
            type="button"
            onClick={() => router.push('/chat')}
            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
          >
            Create / Open in Chat
          </button>
        </div>

        {groups.length === 0 ? (
          <div className="cc-card rounded-2xl p-10 text-center text-xs text-[var(--cc-text-muted)] space-y-2">
            <UsersRound className="w-8 h-8 text-emerald-500 mx-auto" />
            <p>You are not in any encrypted groups yet. Create one from the Chats sidebar.</p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {groups.map((g) => (
              <div key={g.id} className="cc-card rounded-2xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">{g.name}</h2>
                    <p className="text-[11px] text-[var(--cc-text-muted)]">
                      {g.members.length} members · Your Role: {g.myRole}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-500 font-mono text-[10px]">
                    <KeyRound className="w-3 h-3" />
                    Epoch #{g.currentKeyEpoch}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {g.members.map((m) => (
                    <span key={m.userId} className="px-2 py-0.5 rounded-lg cc-muted text-[11px]">
                      @{m.user.username}
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedConversationId(g.id);
                      router.push('/chat');
                    }}
                    className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Open Chat
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/conversations/groups/${g.id}/leave`, { method: 'POST' });
                      pushToast(`Left ${g.name}`, 'info');
                      refetch();
                    }}
                    className="px-3 py-2 rounded-xl cc-muted text-rose-400 text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Leave
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
