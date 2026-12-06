'use client';

import { AppShell } from '@/components/AppShell';
import { ChatWorkspace } from '@/components/ChatWorkspace';

export default function ChatPage() {
  return (
    <AppShell>
      <ChatWorkspace />
    </AppShell>
  );
}
