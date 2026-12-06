import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import {
  decodeMessagePayload,
  deriveConversationKey,
  encodeMessagePayload,
  encryptAndSignMessage,
  verifyAndDecryptMessage,
} from './crypto/e2ee.js';
import { getPeerTrust, setPeerTrust } from './crypto/keyStore.js';
import { api } from './services/api.js';
import { connectSocket, disconnectSocket, getSocket } from './services/socket.js';
import { AuthScreen } from './components/AuthScreen.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { ChatWindow } from './components/ChatWindow.jsx';
import { SafetyNumberModal } from './components/SafetyNumberModal.jsx';
import { CryptoInspector } from './components/CryptoInspector.jsx';
import { ProfileKeysModal } from './components/ProfileKeysModal.jsx';

function ChatWorkspace() {
  const { user, token, runtimeKeys, logout, updateProfile } = useAuth();
  const [users, setUsers] = useState([]);
  const [selectedPeerId, setSelectedPeerId] = useState(null);
  const [messagesByPeer, setMessagesByPeer] = useState({});
  const [loadingPeerId, setLoadingPeerId] = useState(null);
  const [typingPeers, setTypingPeers] = useState({});
  const [trustMap, setTrustMap] = useState({});
  const [connected, setConnected] = useState(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectedMessage, setInspectedMessage] = useState(null);
  const [profileModalTab, setProfileModalTab] = useState(null); // null | 'profile' | 'keys'
  const [toast, setToast] = useState(null);

  const aesKeyCacheRef = useRef(new Map());
  const usersRef = useRef(users);
  usersRef.current = users;
  const selectedPeerIdRef = useRef(selectedPeerId);
  selectedPeerIdRef.current = selectedPeerId;
  const toastTimerRef = useRef(null);

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const selectedPeer = useMemo(
    () => users.find((u) => u.id === selectedPeerId) || null,
    [users, selectedPeerId]
  );

  const getConversationKey = useCallback(
    async (peer) => {
      const cacheKey = `${peer.id}:${peer.keyFingerprint}`;
      if (aesKeyCacheRef.current.has(cacheKey)) {
        return aesKeyCacheRef.current.get(cacheKey);
      }
      const key = await deriveConversationKey(
        runtimeKeys.ecdhPrivateKey,
        peer.ecdhPublicJwk,
        user.id,
        peer.id
      );
      aesKeyCacheRef.current.set(cacheKey, key);
      return key;
    },
    [runtimeKeys, user.id]
  );

  const decryptRecord = useCallback(
    async (rawMsg, peer) => {
      const aesKey = await getConversationKey(peer);
      const senderEcdsaPublicJwk =
        rawMsg.senderId === user.id ? user.ecdsaPublicJwk : peer.ecdsaPublicJwk;
      const result = await verifyAndDecryptMessage({
        message: rawMsg,
        conversationAesKey: aesKey,
        senderEcdsaPublicJwk,
      });
      const decoded =
        result.plaintext !== null
          ? decodeMessagePayload(result.plaintext)
          : { text: null, attachment: null };
      return {
        ...rawMsg,
        ...result,
        text: decoded.text,
        attachment: decoded.attachment,
      };
    },
    [getConversationKey, user.ecdsaPublicJwk, user.id]
  );

  const loadUsers = useCallback(async () => {
    const { users: fetched } = await api.listUsers();
    setUsers(fetched);

    const trusts = await Promise.all(
      fetched.map(async (p) => [p.id, await getPeerTrust(user.id, p.id)])
    );
    setTrustMap(Object.fromEntries(trusts));
  }, [user.id]);

  useEffect(() => {
    loadUsers().catch(() => {});
  }, [loadUsers]);

  // Connect Socket.IO
  useEffect(() => {
    if (!token || !runtimeKeys) return undefined;

    const socket = connectSocket(token);

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    socket.on('users:new', (newUser) => {
      if (newUser.id === user.id) return;
      setUsers((prev) => {
        if (prev.some((u) => u.id === newUser.id)) return prev;
        return [...prev, { ...newUser, online: false, unreadCount: 0, lastMessageAt: null }];
      });
    });

    socket.on('users:updated', (updatedUser) => {
      if (updatedUser.id === user.id) return;
      setUsers((prev) =>
        prev.map((u) =>
          u.id === updatedUser.id
            ? { ...u, displayName: updatedUser.displayName, bio: updatedUser.bio }
            : u
        )
      );
    });

    socket.on('presence:update', ({ userId, online, lastSeen }) => {
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, online, lastSeen } : u))
      );
    });

    socket.on('typing:update', ({ userId, isTyping }) => {
      setTypingPeers((prev) => ({ ...prev, [userId]: isTyping }));
    });

    socket.on('message:status', ({ messageId, recipientId, status }) => {
      setMessagesByPeer((prev) => {
        const list = prev[recipientId];
        if (!list) return prev;
        return {
          ...prev,
          [recipientId]: list.map((m) => (m.id === messageId ? { ...m, status } : m)),
        };
      });
    });

    socket.on('messages:read', ({ readerId }) => {
      setMessagesByPeer((prev) => {
        const list = prev[readerId];
        if (!list) return prev;
        return {
          ...prev,
          [readerId]: list.map((m) =>
            m.senderId === user.id ? { ...m, status: 'read' } : m
          ),
        };
      });
    });

    socket.on('message:deleted', ({ id, senderId, recipientId }) => {
      const peerId = senderId === user.id ? recipientId : senderId;
      setMessagesByPeer((prev) => {
        const list = prev[peerId];
        if (!list) return prev;
        return {
          ...prev,
          [peerId]: list.filter((m) => m.id !== id),
        };
      });
      setInspectedMessage((curr) => (curr?.id === id ? null : curr));
    });

    socket.on('message:new', async (rawMsg) => {
      const peerId = rawMsg.senderId === user.id ? rawMsg.recipientId : rawMsg.senderId;
      let peer = usersRef.current.find((u) => u.id === peerId);
      if (!peer) {
        try {
          const res = await api.getUser(peerId);
          peer = { ...res.user, unreadCount: 0, lastMessageAt: rawMsg.timestamp };
          setUsers((prev) => (prev.some((u) => u.id === peerId) ? prev : [peer, ...prev]));
        } catch {
          return;
        }
      }

      const decrypted = await decryptRecord(rawMsg, peer);
      const isViewingPeer = selectedPeerIdRef.current === peerId;

      setMessagesByPeer((prev) => {
        const existing = prev[peerId] || [];
        if (existing.some((m) => m.id === decrypted.id)) return prev;
        return { ...prev, [peerId]: [...existing, decrypted] };
      });

      if (rawMsg.senderId !== user.id) {
        if (isViewingPeer) {
          socket.emit('messages:read', { peerId });
        } else {
          socket.emit('message:delivered', {
            messageId: rawMsg.id,
            senderId: rawMsg.senderId,
          });
        }
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === peerId
            ? {
                ...u,
                lastMessageAt: rawMsg.timestamp,
                unreadCount:
                  rawMsg.senderId !== user.id && !isViewingPeer
                    ? (u.unreadCount || 0) + 1
                    : 0,
              }
            : u
        )
      );
    });

    return () => {
      disconnectSocket();
      setConnected(false);
    };
  }, [token, runtimeKeys, user.id, decryptRecord]);

  // Load & decrypt history when selecting a peer
  useEffect(() => {
    if (!selectedPeer) return;
    let active = true;

    async function fetchAndDecrypt() {
      setLoadingPeerId(selectedPeer.id);
      setInspectedMessage(null);
      try {
        const { messages } = await api.getMessages(selectedPeer.id);
        const decrypted = await Promise.all(
          messages.map((raw) => decryptRecord(raw, selectedPeer))
        );
        if (!active) return;
        setMessagesByPeer((prev) => ({ ...prev, [selectedPeer.id]: decrypted }));

        if (
          selectedPeer.unreadCount > 0 ||
          messages.some((m) => m.senderId === selectedPeer.id && m.status !== 'read')
        ) {
          await api.markRead(selectedPeer.id);
          setUsers((prev) =>
            prev.map((u) => (u.id === selectedPeer.id ? { ...u, unreadCount: 0 } : u))
          );
        }
      } finally {
        if (active) setLoadingPeerId(null);
      }
    }

    fetchAndDecrypt();
    return () => {
      active = false;
    };
  }, [selectedPeerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSendMessage = useCallback(
    async ({ text, attachment }) => {
      if (!selectedPeer) return;
      const aesKey = await getConversationKey(selectedPeer);
      const plaintext = encodeMessagePayload({ text, attachment });

      const encrypted = await encryptAndSignMessage({
        plaintext,
        senderId: user.id,
        recipientId: selectedPeer.id,
        senderKeyFingerprint: user.keyFingerprint,
        conversationAesKey: aesKey,
        myEcdsaPrivateKey: runtimeKeys.ecdsaPrivateKey,
      });

      const socket = getSocket();
      await new Promise((resolve, reject) => {
        socket.emit('message:send', encrypted, (ack) => {
          if (!ack?.ok) {
            reject(new Error(ack?.error || 'Failed to send'));
            return;
          }
          const localMessage = {
            ...ack.message,
            plaintext,
            text,
            attachment,
            signatureValid: true,
            error: null,
          };
          setMessagesByPeer((prev) => {
            const list = prev[selectedPeer.id] || [];
            if (list.some((m) => m.id === localMessage.id)) return prev;
            return { ...prev, [selectedPeer.id]: [...list, localMessage] };
          });
          setInspectedMessage(localMessage);
          resolve();
        });
      });
    },
    [selectedPeer, getConversationKey, user.id, user.keyFingerprint, runtimeKeys.ecdsaPrivateKey]
  );

  const handleDeleteMessage = useCallback(
    async (messageId) => {
      try {
        await api.deleteMessage(messageId);
        if (selectedPeerId) {
          setMessagesByPeer((prev) => ({
            ...prev,
            [selectedPeerId]: (prev[selectedPeerId] || []).filter((m) => m.id !== messageId),
          }));
        }
        setInspectedMessage((curr) => (curr?.id === messageId ? null : curr));
        notify('Encrypted message deleted');
      } catch (err) {
        notify(err.message || 'Failed to delete message', 'error');
      }
    },
    [selectedPeerId, notify]
  );

  const handleTypingChange = useCallback(
    (isTyping) => {
      const socket = getSocket();
      if (!socket || !selectedPeerId) return;
      socket.emit(isTyping ? 'typing:start' : 'typing:stop', {
        recipientId: selectedPeerId,
      });
    },
    [selectedPeerId]
  );

  const handleToggleVerify = useCallback(
    async (verified) => {
      if (!selectedPeer) return;
      const record = verified
        ? {
            verified: true,
            fingerprint: selectedPeer.keyFingerprint,
            verifiedAt: Date.now(),
          }
        : { verified: false, fingerprint: null, verifiedAt: null };
      await setPeerTrust(user.id, selectedPeer.id, record);
      setTrustMap((prev) => ({ ...prev, [selectedPeer.id]: record }));
      notify(verified ? 'Peer Safety Number verified' : 'Peer verification cleared');
    },
    [selectedPeer, user.id, notify]
  );

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#060913] text-slate-100 flex relative">
      <Sidebar
        currentUser={user}
        users={users}
        selectedPeerId={selectedPeerId}
        onSelectPeer={setSelectedPeerId}
        onRefreshUsers={loadUsers}
        onOpenProfileModal={(tab) => setProfileModalTab(tab)}
        onLogout={logout}
        typingPeers={typingPeers}
        trustMap={trustMap}
        connected={connected}
      />

      {selectedPeer ? (
        <>
          <ChatWindow
            currentUser={user}
            peer={selectedPeer}
            messages={messagesByPeer[selectedPeer.id] || []}
            loadingMessages={loadingPeerId === selectedPeer.id}
            isTyping={Boolean(typingPeers[selectedPeer.id])}
            trustRecord={trustMap[selectedPeer.id]}
            inspectorOpen={inspectorOpen}
            selectedMessageId={inspectedMessage?.id}
            onToggleInspector={() => setInspectorOpen((o) => !o)}
            onSelectMessage={(msg) => {
              setInspectedMessage(msg);
              setInspectorOpen(true);
            }}
            onOpenSafetyModal={() => setSafetyModalOpen(true)}
            onSendMessage={handleSendMessage}
            onDeleteMessage={handleDeleteMessage}
            onTypingChange={handleTypingChange}
            onBackMobile={() => setSelectedPeerId(null)}
            onNotify={notify}
          />

          {inspectorOpen && (
            <CryptoInspector
              peer={selectedPeer}
              selectedMessage={inspectedMessage}
              onClose={() => setInspectorOpen(false)}
            />
          )}

          {safetyModalOpen && (
            <SafetyNumberModal
              currentUser={user}
              peer={selectedPeer}
              trustRecord={trustMap[selectedPeer.id]}
              onToggleVerify={handleToggleVerify}
              onClose={() => setSafetyModalOpen(false)}
              onNotify={notify}
            />
          )}
        </>
      ) : (
        <main className="hidden md:flex flex-1 flex-col items-center justify-center p-8 text-center bg-[#060913] relative overflow-hidden">
          <div className="pointer-events-none absolute w-96 h-96 rounded-full bg-emerald-500/5 blur-3xl" />
          <div className="relative max-w-md">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto mb-5 animate-float-slow">
              <ShieldCheck className="w-8 h-8 text-emerald-400" />
            </div>
            <h2 className="text-2xl font-bold text-white tracking-tight">CipherChat Workspace</h2>
            <p className="text-sm text-slate-400 mt-2.5 leading-relaxed">
              Select a contact on the left to establish an{' '}
              <code className="text-emerald-300 font-mono text-xs">ECDH P-256</code> session and
              exchange end-to-end encrypted messages and files.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setProfileModalTab('keys')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-xs text-slate-200 transition cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
                View My Public Keys
              </button>
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-400">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                Zero-Knowledge Active
              </div>
            </div>
          </div>
        </main>
      )}

      {profileModalTab && (
        <ProfileKeysModal
          user={user}
          initialTab={profileModalTab}
          onSaveProfile={updateProfile}
          onClose={() => setProfileModalTab(null)}
          onNotify={notify}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border shadow-xl text-xs font-medium flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-950/90 border-red-500/40 text-red-200'
              : 'bg-slate-900/95 border-emerald-500/40 text-emerald-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

function RootGate() {
  const { user, runtimeKeys, initializing } = useAuth();

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#060913] flex items-center justify-center text-sm text-slate-400">
        Restoring encrypted key session...
      </div>
    );
  }

  if (!user || !runtimeKeys) {
    return <AuthScreen />;
  }

  return <ChatWorkspace />;
}

export default function App() {
  return (
    <AuthProvider>
      <RootGate />
    </AuthProvider>
  );
}
