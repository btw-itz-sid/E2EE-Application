import { create } from 'zustand';
import type { DeviceKeyMaterial, PublicEcJwk } from '@cipherchat/crypto';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: 'USER' | 'ADMIN';
  avatarUrl: string | null;
  bio: string;
  statusText: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  lastSeenVisibility: 'EVERYONE' | 'CONTACTS' | 'NOBODY';
  readReceiptsEnabled: boolean;
  typingIndicatorsEnabled: boolean;
}

export interface ActivePublicKey {
  id: string;
  userId: string;
  deviceId: string;
  ecdhPublicJwk: PublicEcJwk;
  ecdsaPublicJwk: PublicEcJwk;
  fingerprint: string;
  keyVersion: number;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface AppState {
  theme: 'dark' | 'light';
  setTheme: (theme: 'dark' | 'light') => void;
  toggleTheme: () => void;

  user: AuthUser | null;
  deviceId: string | null;
  publicKey: ActivePublicKey | null;
  deviceKeys: DeviceKeyMaterial | null;
  authChecked: boolean;

  setAuthSession: (payload: {
    user: AuthUser;
    deviceId: string;
    publicKey: ActivePublicKey | null;
    deviceKeys: DeviceKeyMaterial | null;
  }) => void;
  updateUser: (partial: Partial<AuthUser>) => void;
  setAuthChecked: (checked: boolean) => void;
  clearAuthSession: () => void;

  socketConnected: boolean;
  setSocketConnected: (connected: boolean) => void;

  onlineMap: Record<string, { online: boolean; lastSeenAt?: string | null }>;
  setPeerPresence: (userId: string, online: boolean, lastSeenAt?: string | null) => void;

  typingMap: Record<string, Record<string, boolean>>;
  setPeerTyping: (conversationId: string, userId: string, isTyping: boolean) => void;

  selectedConversationId: string | null;
  setSelectedConversationId: (id: string | null) => void;

  toasts: ToastItem[];
  pushToast: (message: string, type?: ToastItem['type']) => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppState>((set) => ({
  theme: 'dark',
  setTheme: (theme) => set({ theme }),
  toggleTheme: () =>
    set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),

  user: null,
  deviceId: null,
  publicKey: null,
  deviceKeys: null,
  authChecked: false,

  setAuthSession: ({ user, deviceId, publicKey, deviceKeys }) =>
    set({ user, deviceId, publicKey, deviceKeys, authChecked: true }),
  updateUser: (partial) =>
    set((s) => ({ user: s.user ? { ...s.user, ...partial } : null })),
  setAuthChecked: (authChecked) => set({ authChecked }),
  clearAuthSession: () =>
    set({
      user: null,
      deviceId: null,
      publicKey: null,
      deviceKeys: null,
      selectedConversationId: null,
      socketConnected: false,
      authChecked: true,
    }),

  socketConnected: false,
  setSocketConnected: (socketConnected) => set({ socketConnected }),

  onlineMap: {},
  setPeerPresence: (userId, online, lastSeenAt) =>
    set((s) => ({
      onlineMap: { ...s.onlineMap, [userId]: { online, lastSeenAt } },
    })),

  typingMap: {},
  setPeerTyping: (conversationId, userId, isTyping) =>
    set((s) => ({
      typingMap: {
        ...s.typingMap,
        [conversationId]: {
          ...(s.typingMap[conversationId] ?? {}),
          [userId]: isTyping,
        },
      },
    })),

  selectedConversationId: null,
  setSelectedConversationId: (selectedConversationId) => set({ selectedConversationId }),

  toasts: [],
  pushToast: (message, type = 'info') => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts, { id, message, type }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3400);
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
