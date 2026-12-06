'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { loadUserDeviceKeys } from '@/lib/keyStore';
import { connectCipherSocket, disconnectCipherSocket } from '@/lib/socket';
import { useAppStore, type ActivePublicKey, type AuthUser } from '@/stores/useAppStore';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, retry: 1 },
        },
      })
  );

  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const user = useAppStore((s) => s.user);
  const setAuthSession = useAppStore((s) => s.setAuthSession);
  const setAuthChecked = useAppStore((s) => s.setAuthChecked);
  const setSocketConnected = useAppStore((s) => s.setSocketConnected);
  const setPeerPresence = useAppStore((s) => s.setPeerPresence);
  const setPeerTyping = useAppStore((s) => s.setPeerTyping);
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  useEffect(() => {
    const savedTheme =
      typeof window !== 'undefined' ? window.localStorage.getItem('cc_theme') : null;
    if (savedTheme === 'light' || savedTheme === 'dark') {
      setTheme(savedTheme);
    }
  }, [setTheme]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('cc_theme', theme);
  }, [theme]);

  // Hydrate authenticated session via HTTP-only cookies + IndexedDB non-extractable device keys
  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        const res = await apiFetch<{
          user: AuthUser;
          publicKey: ActivePublicKey | null;
          deviceId: string;
        }>('/auth/me');
        const storedKeys = await loadUserDeviceKeys(res.user.id);
        if (!active) return;
        setAuthSession({
          user: res.user,
          deviceId: res.deviceId,
          publicKey: res.publicKey,
          deviceKeys: storedKeys
            ? {
                ecdhPrivateKey: storedKeys.ecdhPrivateKey,
                ecdsaPrivateKey: storedKeys.ecdsaPrivateKey,
                ecdhPublicJwk: storedKeys.ecdhPublicJwk,
                ecdsaPublicJwk: storedKeys.ecdsaPublicJwk,
                fingerprint: storedKeys.fingerprint,
              }
            : null,
        });
      } catch {
        if (active) setAuthChecked(true);
      }
    }
    hydrate();
    return () => {
      active = false;
    };
  }, [setAuthSession, setAuthChecked]);

  // Global Socket.IO connection for presence & typing updates
  useEffect(() => {
    if (!user) {
      disconnectCipherSocket();
      return;
    }
    const socket = connectCipherSocket();

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    const onPresence = (data: { userId: string; online: boolean; lastSeenAt?: string }) => {
      setPeerPresence(data.userId, data.online, data.lastSeenAt);
    };
    const onTyping = (data: { conversationId: string; userId: string; isTyping: boolean }) => {
      setPeerTyping(data.conversationId, data.userId, data.isTyping);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('presence:update', onPresence);
    socket.on('typing:update', onTyping);

    if (socket.connected) setSocketConnected(true);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('presence:update', onPresence);
      socket.off('typing:update', onTyping);
    };
  }, [user, setSocketConnected, setPeerPresence, setPeerTyping]);

  return (
    <QueryClientProvider client={queryClient}>
      {children}

      {/* Global Toast Notifications */}
      <div className="fixed bottom-20 md:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              className="pointer-events-auto cc-card px-3.5 py-2.5 rounded-xl shadow-lg flex items-center gap-2.5 text-xs font-medium"
            >
              {t.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              ) : t.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              ) : (
                <Info className="w-4 h-4 text-teal-500 shrink-0" />
              )}
              <span className="flex-1">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </QueryClientProvider>
  );
}
