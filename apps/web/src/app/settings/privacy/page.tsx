'use client';

import { useEffect, useState } from 'react';
import { Eye, Save } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/useAppStore';

export default function PrivacySettingsPage() {
  const user = useAppStore((s) => s.user);
  const updateUser = useAppStore((s) => s.updateUser);
  const pushToast = useAppStore((s) => s.pushToast);

  const [lastSeenVisibility, setLastSeenVisibility] = useState<'EVERYONE' | 'CONTACTS' | 'NOBODY'>(
    'EVERYONE'
  );
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [typingIndicatorsEnabled, setTypingIndicatorsEnabled] = useState(true);

  useEffect(() => {
    if (!user) return;
    setLastSeenVisibility(user.lastSeenVisibility);
    setReadReceiptsEnabled(user.readReceiptsEnabled);
    setTypingIndicatorsEnabled(user.typingIndicatorsEnabled);
  }, [user]);

  async function savePrivacy() {
    const res = await apiFetch<{
      privacy: {
        lastSeenVisibility: 'EVERYONE' | 'CONTACTS' | 'NOBODY';
        readReceiptsEnabled: boolean;
        typingIndicatorsEnabled: boolean;
      };
    }>('/users/privacy', {
      method: 'PATCH',
      body: JSON.stringify({
        lastSeenVisibility,
        readReceiptsEnabled,
        typingIndicatorsEnabled,
      }),
    });
    updateUser(res.privacy);
    pushToast('Privacy settings updated', 'success');
  }

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <Eye className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Privacy Controls</h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Control presence visibility, read receipts, and typing indicators.
            </p>
          </div>
        </div>

        <div className="cc-card rounded-2xl p-6 space-y-5 text-xs">
          <div>
            <label className="block font-semibold mb-1.5">Last Seen &amp; Online Visibility</label>
            <select
              value={lastSeenVisibility}
              onChange={(e) =>
                setLastSeenVisibility(e.target.value as 'EVERYONE' | 'CONTACTS' | 'NOBODY')
              }
              className="w-full px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)]"
            >
              <option value="EVERYONE">Everyone</option>
              <option value="CONTACTS">My Contacts Only</option>
              <option value="NOBODY">Nobody (Hide Online Status)</option>
            </select>
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl cc-muted cursor-pointer">
            <span>Send Read Receipts</span>
            <input
              type="checkbox"
              checked={readReceiptsEnabled}
              onChange={(e) => setReadReceiptsEnabled(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl cc-muted cursor-pointer">
            <span>Share Typing Indicators</span>
            <input
              type="checkbox"
              checked={typingIndicatorsEnabled}
              onChange={(e) => setTypingIndicatorsEnabled(e.target.checked)}
            />
          </label>

          <button
            type="button"
            onClick={savePrivacy}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Save Privacy Preferences
          </button>
        </div>
      </div>
    </AppShell>
  );
}
