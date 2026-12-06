'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Save, User } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function ProfilePage() {
  const user = useAppStore((s) => s.user);
  const updateUser = useAppStore((s) => s.updateUser);
  const pushToast = useAppStore((s) => s.pushToast);

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [statusText, setStatusText] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setBio(user.bio);
    setStatusText(user.statusText);
    setAvatarUrl(user.avatarUrl || '');
  }, [user]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{
        user: { displayName: string; bio: string; statusText: string; avatarUrl: string | null };
      }>('/users/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim(),
          bio: bio.trim(),
          statusText: statusText.trim(),
          avatarUrl: avatarUrl.trim() || null,
        }),
      });
      updateUser(res.user);
      pushToast('Profile updated', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update profile', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <User className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Profile Settings</h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Manage your public profile metadata visible to other CipherChat users.
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="cc-card rounded-2xl p-6 space-y-4 text-sm">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5">Username</label>
              <input
                disabled
                value={user ? `@${user.username}` : ''}
                className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-xs font-mono opacity-75"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Email</label>
              <input
                disabled
                value={user?.email || ''}
                className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-xs opacity-75"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Status</label>
            <input
              type="text"
              value={statusText}
              onChange={(e) => setStatusText(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Bio</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </form>
      </div>
    </AppShell>
  );
}
