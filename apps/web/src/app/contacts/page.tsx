'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Ban, Check, MessageSquare, Search, ShieldCheck, UserPlus, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function ContactsPage() {
  const router = useRouter();
  const pushToast = useAppStore((s) => s.pushToast);
  const setSelectedConversationId = useAppStore((s) => s.setSelectedConversationId);
  const [search, setSearch] = useState('');

  const { data: contactsData, refetch } = useQuery({
    queryKey: ['contacts-full'],
    queryFn: () =>
      apiFetch<{
        contacts: Array<{
          id: string;
          peerId: string;
          verifiedKeyFp: string | null;
          keyChanged: boolean;
          peer: {
            id: string;
            username: string;
            displayName: string;
            bio: string;
            online: boolean;
            activePublicKey: { fingerprint: string } | null;
          };
        }>;
        incomingRequests: Array<{
          id: string;
          sender: { id: string; username: string; displayName: string; bio: string };
        }>;
        outgoingRequests: Array<{
          id: string;
          receiver: { id: string; username: string; displayName: string };
        }>;
        blockedUsers: Array<{
          id: string;
          blockedId: string;
          blocked: { id: string; username: string; displayName: string };
        }>;
      }>('/contacts'),
  });

  const { data: searchData } = useQuery({
    queryKey: ['directory-search', search],
    queryFn: () =>
      apiFetch<{
        users: Array<{
          id: string;
          username: string;
          displayName: string;
          bio: string;
          online: boolean;
        }>;
      }>(`/users/search?q=${encodeURIComponent(search)}`),
  });

  async function startChat(peerId: string) {
    const { conversation } = await apiFetch<{ conversation: { id: string } }>(
      '/conversations/direct',
      { method: 'POST', body: JSON.stringify({ peerId }) }
    );
    setSelectedConversationId(conversation.id);
    router.push('/chat');
  }

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold">Contacts &amp; Directory</h1>
          <p className="text-xs text-[var(--cc-text-muted)] mt-1">
            Discover users, manage contact requests, verify fingerprints, or block accounts.
          </p>
        </div>

        {/* User Search */}
        <section className="cc-card rounded-2xl p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search registered users by username or display name..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {(searchData?.users ?? []).map((u) => (
              <div key={u.id} className="p-3.5 rounded-xl cc-muted flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{u.displayName}</p>
                  <p className="text-xs text-[var(--cc-text-muted)] truncate">@{u.username}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch('/contacts/requests', {
                          method: 'POST',
                          body: JSON.stringify({ receiverId: u.id }),
                        });
                        pushToast(`Contact request sent to @${u.username}`, 'success');
                        refetch();
                      } catch (err) {
                        pushToast(err instanceof Error ? err.message : 'Request failed', 'error');
                      }
                    }}
                    title="Send contact request"
                    className="p-2 rounded-lg cc-card hover:text-emerald-500 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startChat(u.id)}
                    title="Message directly"
                    className="p-2 rounded-lg bg-emerald-600 text-white cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Incoming Contact Requests */}
        {(contactsData?.incomingRequests.length ?? 0) > 0 && (
          <section className="cc-card rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold">Incoming Contact Requests</h2>
            {contactsData!.incomingRequests.map((req) => (
              <div key={req.id} className="p-3 rounded-xl cc-muted flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold">{req.sender.displayName}</p>
                  <p className="text-[11px] text-[var(--cc-text-muted)]">@{req.sender.username}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/contacts/requests/${req.id}/respond`, {
                        method: 'POST',
                        body: JSON.stringify({ action: 'ACCEPT' }),
                      });
                      pushToast('Contact request accepted', 'success');
                      refetch();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Accept
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/contacts/requests/${req.id}/respond`, {
                        method: 'POST',
                        body: JSON.stringify({ action: 'REJECT' }),
                      });
                      refetch();
                    }}
                    className="px-3 py-1.5 rounded-lg cc-card text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Saved Contacts */}
        <section className="cc-card rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold">My Contacts ({contactsData?.contacts.length ?? 0})</h2>
          {(contactsData?.contacts.length ?? 0) === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)]">No accepted contacts yet.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {contactsData!.contacts.map((c) => (
                <div key={c.id} className="p-3.5 rounded-xl cc-muted flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">{c.peer.displayName}</span>
                      {c.verifiedKeyFp && !c.keyChanged && (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--cc-text-muted)] font-mono truncate">
                      @{c.peer.username} · {c.peer.activePublicKey?.fingerprint.slice(0, 10) || 'no key'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startChat(c.peerId)}
                      className="p-2 rounded-lg bg-emerald-600 text-white cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/users/${c.peerId}/block`, { method: 'POST' });
                        pushToast(`Blocked @${c.peer.username}`, 'info');
                        refetch();
                      }}
                      title="Block user"
                      className="p-2 rounded-lg cc-card text-rose-400 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Blocked Users */}
        {(contactsData?.blockedUsers.length ?? 0) > 0 && (
          <section className="cc-card rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold">Blocked Accounts</h2>
            {contactsData!.blockedUsers.map((b) => (
              <div key={b.id} className="p-3 rounded-xl cc-muted flex items-center justify-between text-xs">
                <span>
                  {b.blocked.displayName} (@{b.blocked.username})
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/users/${b.blockedId}/block`, { method: 'DELETE' });
                    pushToast('User unblocked', 'success');
                    refetch();
                  }}
                  className="px-3 py-1 rounded-lg cc-card font-semibold cursor-pointer"
                >
                  Unblock
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </AppShell>
  );
}
