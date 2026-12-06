'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  Bell,
  BookOpen,
  FlaskConical,
  KeyRound,
  LogOut,
  MessageSquare,
  Moon,
  Shield,
  ShieldAlert,
  Sun,
  User,
  Users,
  UsersRound,
} from 'lucide-react';
import { CipherChatLogo } from './Logo';
import { useAppStore } from '@/stores/useAppStore';
import { apiFetch } from '@/lib/api';
import { disconnectCipherSocket } from '@/lib/socket';
import { cn } from '@/lib/cn';

const NAV_ITEMS = [
  { href: '/chat', label: 'Chats', icon: MessageSquare },
  { href: '/contacts', label: 'Contacts', icon: Users },
  { href: '/groups', label: 'Groups', icon: UsersRound },
  { href: '/verify', label: 'Verify', icon: KeyRound },
  { href: '/security', label: 'Security', icon: Shield },
  { href: '/cipherlab', label: 'CipherLab', icon: FlaskConical },
];

const SECONDARY_ITEMS = [
  { href: '/profile', label: 'Profile', icon: User },
  { href: '/settings/notifications', label: 'Notifications', icon: Bell },
  { href: '/about', label: 'About', icon: BookOpen },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAppStore((s) => s.user);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const socketConnected = useAppStore((s) => s.socketConnected);
  const clearAuthSession = useAppStore((s) => s.clearAuthSession);
  const pushToast = useAppStore((s) => s.pushToast);

  async function handleLogout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    disconnectCipherSocket();
    clearAuthSession();
    pushToast('Signed out and session revoked', 'info');
    router.push('/login');
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden md:flex w-16 lg:w-56 flex-col justify-between border-r border-[var(--cc-border)] bg-[var(--cc-surface)] shrink-0">
        <div>
          <div className="h-16 px-3 lg:px-4 border-b border-[var(--cc-border)] flex items-center justify-between">
            <Link href="/chat" className="flex items-center">
              <CipherChatLogo size={32} className="lg:hidden" />
              <CipherChatLogo size={32} showWordmark className="hidden lg:inline-flex" />
            </Link>
          </div>

          <nav className="p-2.5 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition',
                    active
                      ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/25'
                      : 'text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-muted)] hover:text-[var(--cc-text)]'
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">{item.label}</span>
                </Link>
              );
            })}

            {user?.role === 'ADMIN' && (
              <Link
                href="/admin"
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition',
                  pathname === '/admin'
                    ? 'bg-teal-500/15 text-teal-400 border border-teal-500/25'
                    : 'text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-muted)] hover:text-[var(--cc-text)]'
                )}
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span className="hidden lg:inline">Admin</span>
              </Link>
            )}

            <div className="my-2 border-t border-[var(--cc-border)]" />

            {SECONDARY_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition',
                    active
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-muted)] hover:text-[var(--cc-text)]'
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-2.5 border-t border-[var(--cc-border)] space-y-1.5">
          {user && (
            <div className="hidden lg:flex items-center justify-between px-3 py-2 rounded-xl cc-muted text-xs">
              <div className="min-w-0">
                <p className="font-semibold truncate">{user.displayName}</p>
                <p className="text-[11px] text-[var(--cc-text-muted)] truncate">
                  @{user.username}
                </p>
              </div>
              <span
                title={socketConnected ? 'Socket Connected' : 'Reconnecting'}
                className={cn(
                  'w-2.5 h-2.5 rounded-full shrink-0',
                  socketConnected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                )}
              />
            </div>
          )}

          <div className="flex flex-col lg:flex-row gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              title="Toggle theme"
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl cc-muted text-xs font-medium hover:opacity-90 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden lg:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">{children}</div>

      {/* Mobile WhatsApp-inspired Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 h-16 bg-[var(--cc-surface)] border-t border-[var(--cc-border)] flex items-center justify-around px-2 z-40">
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-[10px] font-medium',
                active ? 'text-emerald-500' : 'text-[var(--cc-text-muted)]'
              )}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
