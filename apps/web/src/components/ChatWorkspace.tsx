'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ArrowLeft,
  BellOff,
  Check,
  CheckCheck,
  Database,
  Download,
  Edit3,
  FileText,
  Flag,
  Lock,
  Mic,
  Paperclip,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Smile,
  Square,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import {
  decryptDownloadedFile,
  derivePairwiseConversationKey,
  encryptAndSignPayload,
  encryptFileForUpload,
  generateGroupEpochKey,
  importGroupEpochKey,
  ReplayGuard,
  toBufferSource,
  unwrapGroupKeyFromPeer,
  verifyAndDecryptPayload,
  wrapGroupKeyForPeer,
  type PublicEcJwk,
} from '@cipherchat/crypto';
import type { DecryptedMessageEnvelope, EncryptedAttachmentPayloadMeta } from '@cipherchat/shared';
import { apiFetch, downloadEncryptedBlob } from '@/lib/api';
import {
  loadGroupEpochKey,
  loadLocalPeerTrust,
  saveGroupEpochKey,
  saveLocalPeerTrust,
} from '@/lib/keyStore';
import { getCipherSocket } from '@/lib/socket';
import { useAppStore } from '@/stores/useAppStore';
import { SafetyNumberModal } from './SafetyNumberModal';
import { cn } from '@/lib/cn';

interface MemberUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  statusText: string;
  online: boolean;
  lastSeenAt: string | null;
  activePublicKey: {
    id: string;
    ecdhPublicJwk: PublicEcJwk;
    ecdsaPublicJwk: PublicEcJwk;
    fingerprint: string;
  } | null;
}

interface ConversationDTO {
  id: string;
  type: 'DIRECT' | 'GROUP';
  name: string | null;
  description: string | null;
  currentKeyEpoch: number;
  lastMessageAt: string | null;
  isArchived: boolean;
  isMuted: boolean;
  unreadCount: number;
  myRole: 'ADMIN' | 'MEMBER';
  members: Array<{ userId: string; role: 'ADMIN' | 'MEMBER'; user: MemberUser }>;
}

interface RawMessageDTO {
  id: string;
  conversationId: string;
  senderId: string;
  clientMessageId: string;
  messageType: 'TEXT' | 'ATTACHMENT' | 'REPLY' | 'SYSTEM';
  ciphertext: string;
  nonce: string;
  signature: string | null;
  aad: string;
  encryptionVersion: string;
  groupKeyEpoch: number | null;
  replyToMessageId: string | null;
  isPinned: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  sender: { id: string; username: string; displayName: string };
  senderPublicKey: {
    id: string;
    ecdhPublicJwk: PublicEcJwk;
    ecdsaPublicJwk: PublicEcJwk;
    fingerprint: string;
  } | null;
  receipts: Array<{ userId: string; status: 'SENT' | 'DELIVERED' | 'READ' }>;
  reactions: Array<{
    id: string;
    userId: string;
    encryptedTag: string;
    nonce: string;
    aad: string;
  }>;
  attachments: Array<{ id: string; encryptedSize: number; sha256Ciphertext: string }>;
}

interface DecryptedMessage extends RawMessageDTO {
  text: string;
  attachment: EncryptedAttachmentPayloadMeta | null;
  replyPreview: string | null;
  signatureValid: boolean;
  decryptError: string | null;
  decryptedReactions: Array<{ userId: string; emoji: string }>;
}

const REACTION_EMOJIS = ['👍', '❤️', '😂', '🔐', '🔥', '🎉'];

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ChatWorkspace() {
  const user = useAppStore((s) => s.user);
  const publicKey = useAppStore((s) => s.publicKey);
  const deviceKeys = useAppStore((s) => s.deviceKeys);
  const selectedConversationId = useAppStore((s) => s.selectedConversationId);
  const setSelectedConversationId = useAppStore((s) => s.setSelectedConversationId);
  const onlineMap = useAppStore((s) => s.onlineMap);
  const typingMap = useAppStore((s) => s.typingMap);
  const pushToast = useAppStore((s) => s.pushToast);

  const [filter, setFilter] = useState<'all' | 'direct' | 'groups' | 'archived'>('all');
  const [convSearch, setConvSearch] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);

  const [messagesMap, setMessagesMap] = useState<Record<string, DecryptedMessage[]>>({});
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<DecryptedMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<DecryptedMessage | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [reactionTargetId, setReactionTargetId] = useState<string | null>(null);

  const [infoPanelOpen, setInfoPanelOpen] = useState(false);
  const [inspectedMsg, setInspectedMsg] = useState<DecryptedMessage | null>(null);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<DecryptedMessage | null>(null);
  const [verifiedMap, setVerifiedMap] = useState<Record<string, string | null>>({});

  // Decrypted attachment object URLs cached by attachmentId
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});

  const dmKeyCache = useRef(new Map<string, CryptoKey>());
  const groupKeyCache = useRef(new Map<string, CryptoKey>());
  const replayGuard = useRef(new ReplayGuard());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const { data: convData, refetch: refetchConversations } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiFetch<{ conversations: ConversationDTO[] }>('/conversations'),
    enabled: Boolean(user),
  });

  const { data: contactsData } = useQuery({
    queryKey: ['contacts'],
    queryFn: () =>
      apiFetch<{
        contacts: Array<{
          peerId: string;
          verifiedKeyFp: string | null;
          peer: MemberUser;
        }>;
      }>('/contacts'),
    enabled: Boolean(user),
  });

  const conversations = useMemo(() => convData?.conversations ?? [], [convData]);
  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId]
  );

  const peerMember = useMemo(() => {
    if (!selectedConv || selectedConv.type !== 'DIRECT' || !user) return null;
    return selectedConv.members.find((m) => m.userId !== user.id)?.user ?? null;
  }, [selectedConv, user]);

  // Sync peer verification map from server + IndexedDB
  useEffect(() => {
    if (!user || !contactsData?.contacts) return;
    const next: Record<string, string | null> = {};
    Promise.all(
      contactsData.contacts.map(async (c) => {
        const local = await loadLocalPeerTrust(user.id, c.peerId);
        next[c.peerId] = c.verifiedKeyFp ?? local?.fingerprint ?? null;
      })
    ).then(() => setVerifiedMap(next));
  }, [contactsData, user]);

  const getDirectAesKey = useCallback(
    async (conv: ConversationDTO, peer: MemberUser): Promise<CryptoKey | null> => {
      if (!deviceKeys || !peer.activePublicKey) return null;
      const cacheKey = `${conv.id}:${peer.activePublicKey.fingerprint}`;
      const cached = dmKeyCache.current.get(cacheKey);
      if (cached) return cached;
      const key = await derivePairwiseConversationKey({
        myEcdhPrivateKey: deviceKeys.ecdhPrivateKey,
        peerEcdhPublicJwk: peer.activePublicKey.ecdhPublicJwk,
        conversationId: conv.id,
      });
      dmKeyCache.current.set(cacheKey, key);
      return key;
    },
    [deviceKeys]
  );

  const getGroupEpochAesKey = useCallback(
    async (conversationId: string, epoch: number): Promise<CryptoKey | null> => {
      if (!deviceKeys) return null;
      const cacheKey = `${conversationId}:${epoch}`;
      if (groupKeyCache.current.has(cacheKey)) {
        return groupKeyCache.current.get(cacheKey)!;
      }
      const idbKey = await loadGroupEpochKey(conversationId, epoch);
      if (idbKey) {
        groupKeyCache.current.set(cacheKey, idbKey);
        return idbKey;
      }

      const { envelopes } = await apiFetch<{
        envelopes: Array<{
          groupKeyEpoch: number;
          wrappedKeyCiphertext: string;
          nonce: string;
          aad: string;
          senderPublicKey: { ecdhPublicJwk: PublicEcJwk } | null;
        }>;
      }>(`/conversations/${conversationId}/envelopes`);

      for (const env of envelopes) {
        if (!env.senderPublicKey) continue;
        try {
          const unwrapped = await unwrapGroupKeyFromPeer({
            wrappedKeyCiphertext: env.wrappedKeyCiphertext,
            nonce: env.nonce,
            aad: env.aad,
            myEcdhPrivateKey: deviceKeys.ecdhPrivateKey,
            senderEcdhPublicJwk: env.senderPublicKey.ecdhPublicJwk,
            conversationId,
          });
          const k = `${conversationId}:${env.groupKeyEpoch}`;
          groupKeyCache.current.set(k, unwrapped);
          await saveGroupEpochKey(conversationId, env.groupKeyEpoch, unwrapped);
        } catch {
          // ignore envelopes for other keys
        }
      }

      return groupKeyCache.current.get(cacheKey) ?? null;
    },
    [deviceKeys]
  );

  const decryptMessageItem = useCallback(
    async (raw: RawMessageDTO, conv: ConversationDTO): Promise<DecryptedMessage> => {
      if (raw.deletedAt || raw.ciphertext === '[deleted]') {
        return {
          ...raw,
          text: 'This message was deleted',
          attachment: null,
          replyPreview: null,
          signatureValid: true,
          decryptError: null,
          decryptedReactions: [],
        };
      }

      let aesKey: CryptoKey | null = null;
      if (conv.type === 'DIRECT') {
        const peer = conv.members.find((m) => m.userId !== user?.id)?.user;
        if (peer) aesKey = await getDirectAesKey(conv, peer);
      } else {
        aesKey = await getGroupEpochAesKey(conv.id, raw.groupKeyEpoch ?? conv.currentKeyEpoch);
      }

      if (!aesKey) {
        return {
          ...raw,
          text: '',
          attachment: null,
          replyPreview: null,
          signatureValid: false,
          decryptError: 'Missing device key or group epoch key to decrypt this message',
          decryptedReactions: [],
        };
      }

      const res = await verifyAndDecryptPayload({
        ciphertext: raw.ciphertext,
        nonce: raw.nonce,
        aad: raw.aad,
        expectedAadPrefix: `${conv.id}|`,
        signature: raw.signature,
        senderEcdsaPublicJwk: raw.senderPublicKey?.ecdsaPublicJwk ?? null,
        aesKey,
      });

      let text = '';
      let attachment: EncryptedAttachmentPayloadMeta | null = null;
      let replyPreview: string | null = null;
      if (res.plaintext !== null) {
        try {
          const parsed = JSON.parse(res.plaintext) as DecryptedMessageEnvelope;
          if (parsed && parsed.v === 1) {
            text = parsed.text ?? '';
            attachment = parsed.attachment ?? null;
            replyPreview = parsed.replyPreview ?? null;
          } else {
            text = res.plaintext;
          }
        } catch {
          text = res.plaintext;
        }
      }

      // Decrypt encrypted reactions locally
      const decryptedReactions: Array<{ userId: string; emoji: string }> = [];
      for (const r of raw.reactions || []) {
        const rDec = await verifyAndDecryptPayload({
          ciphertext: r.encryptedTag,
          nonce: r.nonce,
          aad: r.aad,
          aesKey,
        });
        if (rDec.plaintext) {
          decryptedReactions.push({ userId: r.userId, emoji: rDec.plaintext });
        }
      }

      return {
        ...raw,
        text,
        attachment,
        replyPreview,
        signatureValid: res.signatureValid,
        decryptError: res.error,
        decryptedReactions,
      };
    },
    [getDirectAesKey, getGroupEpochAesKey, user?.id]
  );

  // Load & decrypt messages when selecting a conversation
  useEffect(() => {
    if (!selectedConv || !user || !deviceKeys) return;
    let active = true;
    const socket = getCipherSocket();
    socket?.emit('conversation:join', { conversationId: selectedConv.id });

    async function load() {
      setLoadingMsgs(true);
      setInspectedMsg(null);
      try {
        const { messages } = await apiFetch<{ messages: RawMessageDTO[] }>(
          `/conversations/${selectedConv!.id}/messages?limit=60`
        );
        const decrypted = await Promise.all(
          messages.map((m) => decryptMessageItem(m, selectedConv!))
        );
        if (!active) return;
        setMessagesMap((prev) => ({ ...prev, [selectedConv!.id]: decrypted }));
        await apiFetch(`/conversations/${selectedConv!.id}/read`, { method: 'POST' });
        refetchConversations();
      } finally {
        if (active) setLoadingMsgs(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [selectedConv?.id, deviceKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time Socket.IO message, edit, delete, pin, reaction, and rotation events
  useEffect(() => {
    const socket = getCipherSocket();
    if (!socket || !user) return;

    const onNewMessage = async (raw: RawMessageDTO) => {
      if (!replayGuard.current.register(raw.senderId, raw.clientMessageId)) {
        return; // Replay/duplicate guard
      }
      const conv = conversations.find((c) => c.id === raw.conversationId);
      if (!conv) {
        refetchConversations();
        return;
      }
      const dec = await decryptMessageItem(raw, conv);
      setMessagesMap((prev) => {
        const list = prev[raw.conversationId] ?? [];
        if (list.some((m) => m.id === dec.id)) return prev;
        return { ...prev, [raw.conversationId]: [...list, dec] };
      });

      if (raw.senderId !== user.id) {
        if (selectedConversationId === raw.conversationId) {
          await apiFetch(`/conversations/${raw.conversationId}/read`, { method: 'POST' }).catch(
            () => {}
          );
        } else {
          socket.emit('message:delivered', {
            messageId: raw.id,
            conversationId: raw.conversationId,
          });
        }
      }
      refetchConversations();
    };

    const onEdited = async (raw: RawMessageDTO) => {
      const conv = conversations.find((c) => c.id === raw.conversationId);
      if (!conv) return;
      const existing = (messagesMap[raw.conversationId] ?? []).find((m) => m.id === raw.id);
      const merged: RawMessageDTO = existing
        ? { ...existing, ...raw }
        : raw;
      const dec = await decryptMessageItem(merged, conv);
      setMessagesMap((prev) => ({
        ...prev,
        [raw.conversationId]: (prev[raw.conversationId] ?? []).map((m) =>
          m.id === dec.id ? dec : m
        ),
      }));
    };

    const onDeleted = ({ id, conversationId }: { id: string; conversationId: string }) => {
      setMessagesMap((prev) => ({
        ...prev,
        [conversationId]: (prev[conversationId] ?? []).map((m) =>
          m.id === id
            ? {
                ...m,
                deletedAt: new Date().toISOString(),
                ciphertext: '[deleted]',
                text: 'This message was deleted',
                attachment: null,
              }
            : m
        ),
      }));
    };

    const onPinned = ({
      id,
      conversationId,
      isPinned,
    }: {
      id: string;
      conversationId: string;
      isPinned: boolean;
    }) => {
      setMessagesMap((prev) => ({
        ...prev,
        [conversationId]: (prev[conversationId] ?? []).map((m) =>
          m.id === id ? { ...m, isPinned } : m
        ),
      }));
    };

    const onKeyRotated = () => {
      refetchConversations();
      pushToast('Group encryption key rotated to new epoch', 'info');
    };

    const onGroupCreated = () => refetchConversations();
    const onPresenceUpdate = () => refetchConversations();

    socket.on('message:new', onNewMessage);
    socket.on('message:edited', onEdited);
    socket.on('message:deleted', onDeleted);
    socket.on('message:pinned', onPinned);
    socket.on('group:key_rotated', onKeyRotated);
    socket.on('group:created', onGroupCreated);
    socket.on('presence:update', onPresenceUpdate);

    return () => {
      socket.off('message:new', onNewMessage);
      socket.off('message:edited', onEdited);
      socket.off('message:deleted', onDeleted);
      socket.off('message:pinned', onPinned);
      socket.off('group:key_rotated', onKeyRotated);
      socket.off('group:created', onGroupCreated);
      socket.off('presence:update', onPresenceUpdate);
    };
  }, [conversations, decryptMessageItem, messagesMap, pushToast, refetchConversations, selectedConversationId, user]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messagesMap[selectedConversationId ?? '']?.length]);

  const activeMessages = useMemo(() => {
    const list = messagesMap[selectedConversationId ?? ''] ?? [];
    const q = msgSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        (m.attachment?.originalName.toLowerCase().includes(q) ?? false)
    );
  }, [messagesMap, selectedConversationId, msgSearch]);

  const pinnedMessages = useMemo(
    () => (messagesMap[selectedConversationId ?? ''] ?? []).filter((m) => m.isPinned && !m.deletedAt),
    [messagesMap, selectedConversationId]
  );

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'archived') return c.isArchived;
      if (c.isArchived) return false;
      if (filter === 'direct' && c.type !== 'DIRECT') return false;
      if (filter === 'groups' && c.type !== 'GROUP') return false;
      if (!q) return true;
      const label =
        c.type === 'GROUP'
          ? c.name || 'Group'
          : c.members.find((m) => m.userId !== user?.id)?.user.displayName || '';
      return label.toLowerCase().includes(q);
    });
  }, [conversations, filter, convSearch, user?.id]);

  async function handleSend() {
    if (!selectedConv || !user || !publicKey || !deviceKeys) {
      pushToast('Device encryption keys unavailable', 'error');
      return;
    }
    const text = draft.trim();
    if (!text && !pendingFile) return;

    try {
      // Edit mode
      if (editingMsg) {
        let aesKey: CryptoKey | null = null;
        if (selectedConv.type === 'DIRECT' && peerMember) {
          aesKey = await getDirectAesKey(selectedConv, peerMember);
        } else {
          aesKey = await getGroupEpochAesKey(
            selectedConv.id,
            editingMsg.groupKeyEpoch ?? selectedConv.currentKeyEpoch
          );
        }
        if (!aesKey) throw new Error('Unable to resolve conversation encryption key');

        const envelopeJson = JSON.stringify({
          v: 1,
          text,
          attachment: editingMsg.attachment,
          replyPreview: editingMsg.replyPreview,
        } satisfies DecryptedMessageEnvelope);

        const enc = await encryptAndSignPayload({
          plaintext: envelopeJson,
          aesKey,
          ecdsaPrivateKey: deviceKeys.ecdsaPrivateKey,
          aad: editingMsg.aad,
        });

        await apiFetch(`/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify(enc),
        });
        setEditingMsg(null);
        setDraft('');
        return;
      }

      // Resolve AES key for send (refreshing conversation list if peer key wasn't cached yet)
      let aesKey: CryptoKey | null = null;
      if (selectedConv.type === 'DIRECT' && peerMember) {
        aesKey = await getDirectAesKey(selectedConv, peerMember);
        if (!aesKey) {
          const fresh = await refetchConversations();
          const refreshedConv = fresh.data?.conversations.find((c) => c.id === selectedConv.id);
          const refreshedPeer = refreshedConv?.members.find((m) => m.userId !== user.id)?.user;
          if (refreshedConv && refreshedPeer) {
            aesKey = await getDirectAesKey(refreshedConv, refreshedPeer);
          }
        }
        if (!aesKey) {
          pushToast(
            `@${peerMember.username} has no active browser encryption key yet — ask them to sign in once first.`,
            'error'
          );
          return;
        }
      } else {
        aesKey = await getGroupEpochAesKey(selectedConv.id, selectedConv.currentKeyEpoch);
        if (!aesKey) {
          pushToast(
            `Missing group key for Epoch #${selectedConv.currentKeyEpoch}. Ask a group admin to re-add or rotate keys.`,
            'error'
          );
          return;
        }
      }

      // Optional encrypted attachment upload
      let attachmentMeta: EncryptedAttachmentPayloadMeta | null = null;
      let attachmentId: string | undefined;

      if (pendingFile) {
        setUploadProgress(15);
        const rawBytes = new Uint8Array(await pendingFile.arrayBuffer());
        const encFile = await encryptFileForUpload(rawBytes);
        setUploadProgress(55);

        const form = new FormData();
        form.append('file', new Blob([toBufferSource(encFile.encryptedBytes)]), 'encrypted.bin');
        form.append('conversationId', selectedConv.id);
        form.append('nonce', encFile.fileNonceBase64);
        form.append('sha256Ciphertext', encFile.sha256Ciphertext);

        const uploaded = await apiFetch<{ attachment: { id: string } }>('/attachments/upload', {
          method: 'POST',
          body: form,
        });
        setUploadProgress(90);

        attachmentId = uploaded.attachment.id;
        attachmentMeta = {
          attachmentId: uploaded.attachment.id,
          fileKeyBase64: encFile.fileKeyBase64,
          fileNonceBase64: encFile.fileNonceBase64,
          originalName: pendingFile.name,
          mimeType: pendingFile.type || 'application/octet-stream',
          originalSize: pendingFile.size,
        };
      }

      const clientMessageId = crypto.randomUUID();
      const aad = `${selectedConv.id}|${user.id}|${clientMessageId}|AES-256-GCM-v1`;
      const payloadJson = JSON.stringify({
        v: 1,
        text,
        attachment: attachmentMeta,
        replyPreview: replyTo ? replyTo.text.slice(0, 80) : null,
      } satisfies DecryptedMessageEnvelope);

      const enc = await encryptAndSignPayload({
        plaintext: payloadJson,
        aesKey,
        ecdsaPrivateKey: deviceKeys.ecdsaPrivateKey,
        aad,
      });

      const body = {
        conversationId: selectedConv.id,
        clientMessageId,
        senderPublicKeyId: publicKey.id,
        messageType: attachmentId ? 'ATTACHMENT' : replyTo ? 'REPLY' : 'TEXT',
        ciphertext: enc.ciphertext,
        nonce: enc.nonce,
        signature: enc.signature,
        aad: enc.aad,
        encryptionVersion: enc.encryptionVersion,
        ...(selectedConv.type === 'GROUP' ? { groupKeyEpoch: selectedConv.currentKeyEpoch } : {}),
        ...(replyTo ? { replyToMessageId: replyTo.id } : {}),
        ...(attachmentId ? { attachmentId } : {}),
      };

      const socket = getCipherSocket();
      if (socket?.connected) {
        await new Promise<void>((resolve, reject) => {
          socket.emit('message:send', body, (ack: { ok: boolean; error?: string }) => {
            if (!ack?.ok) reject(new Error(ack?.error || 'Send failed'));
            else resolve();
          });
        });
      } else {
        await apiFetch('/messages', { method: 'POST', body: JSON.stringify(body) });
      }

      setDraft('');
      setPendingFile(null);
      setReplyTo(null);
      setUploadProgress(null);
      socket?.emit('typing:stop', { conversationId: selectedConv.id });
    } catch (err) {
      setUploadProgress(null);
      pushToast(err instanceof Error ? err.message : 'Failed to send encrypted message', 'error');
    }
  }

  async function handleReact(msg: DecryptedMessage, emoji: string) {
    if (!selectedConv || !user || !deviceKeys) return;
    let aesKey: CryptoKey | null = null;
    if (selectedConv.type === 'DIRECT' && peerMember) {
      aesKey = await getDirectAesKey(selectedConv, peerMember);
    } else {
      aesKey = await getGroupEpochAesKey(
        selectedConv.id,
        msg.groupKeyEpoch ?? selectedConv.currentKeyEpoch
      );
    }
    if (!aesKey) return;

    const aad = `reaction|${msg.id}|${user.id}`;
    const enc = await encryptAndSignPayload({
      plaintext: emoji,
      aesKey,
      ecdsaPrivateKey: deviceKeys.ecdsaPrivateKey,
      aad,
    });
    await apiFetch(`/messages/${msg.id}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ encryptedTag: enc.ciphertext, nonce: enc.nonce, aad: enc.aad }),
    });
    setReactionTargetId(null);
    setMessagesMap((prev) => ({
      ...prev,
      [selectedConv.id]: (prev[selectedConv.id] ?? []).map((m) =>
        m.id === msg.id
          ? {
              ...m,
              decryptedReactions: [
                ...m.decryptedReactions.filter((r) => r.userId !== user.id),
                { userId: user.id, emoji },
              ],
            }
          : m
      ),
    }));
  }

  async function handleDownloadOrPreviewAttachment(att: EncryptedAttachmentPayloadMeta) {
    try {
      if (previewUrls[att.attachmentId]) {
        const a = document.createElement('a');
        a.href = previewUrls[att.attachmentId]!;
        a.download = att.originalName;
        a.click();
        return;
      }
      const encryptedBytes = await downloadEncryptedBlob(att.attachmentId);
      const plainBytes = await decryptDownloadedFile({
        encryptedBytes,
        fileKeyBase64: att.fileKeyBase64,
        fileNonceBase64: att.fileNonceBase64,
      });
      const blob = new Blob([toBufferSource(plainBytes)], { type: att.mimeType });
      const url = URL.createObjectURL(blob);
      setPreviewUrls((prev) => ({ ...prev, [att.attachmentId]: url }));

      if (
        !att.mimeType.startsWith('image/') &&
        !att.mimeType.startsWith('audio/') &&
        !att.mimeType.startsWith('video/')
      ) {
        const a = document.createElement('a');
        a.href = url;
        a.download = att.originalName;
        a.click();
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Attachment decryption failed', 'error');
    }
  }

  async function toggleVoiceRecording() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) voiceChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: 'audio/webm' });
        setPendingFile(file);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      pushToast('Microphone permission unavailable', 'error');
    }
  }

  function handleDraftTyping(val: string) {
    setDraft(val);
    const socket = getCipherSocket();
    if (!socket || !selectedConv) return;
    if (val.trim()) {
      socket.emit('typing:start', { conversationId: selectedConv.id });
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('typing:stop', { conversationId: selectedConv.id });
      }, 1500);
    } else {
      socket.emit('typing:stop', { conversationId: selectedConv.id });
    }
  }

  if (!user) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <Lock className="w-10 h-10 text-emerald-500 mb-3" />
        <p className="text-sm font-semibold">Sign in to access your encrypted conversations</p>
        <Link
          href="/login"
          className="mt-4 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  const peerVerifiedFp = peerMember ? verifiedMap[peerMember.id] ?? null : null;
  const peerKeyChanged = Boolean(
    peerVerifiedFp &&
      peerMember?.activePublicKey &&
      peerVerifiedFp !== peerMember.activePublicKey.fingerprint
  );

  return (
    <div className="flex-1 flex h-[calc(100vh-4rem)] md:h-screen overflow-hidden">
      {/* Conversation List Panel */}
      <div
        className={cn(
          selectedConv ? 'hidden md:flex' : 'flex',
          'w-full md:w-80 border-r border-[var(--cc-border)] bg-[var(--cc-surface)] flex-col shrink-0'
        )}
      >
        <div className="p-3.5 border-b border-[var(--cc-border)] space-y-2.5">
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-bold tracking-tight">Messages</h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                title="New Direct Chat"
                className="p-2 rounded-xl cc-muted hover:text-emerald-500 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setNewGroupOpen(true)}
                title="New Encrypted Group"
                className="p-2 rounded-xl cc-muted hover:text-teal-500 cursor-pointer"
              >
                <UsersRound className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Search conversations..."
              className="w-full pl-8 pr-3 py-2 rounded-xl cc-muted border border-[var(--cc-border)] text-xs focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex gap-1 text-[11px]">
            {(['all', 'direct', 'groups', 'archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={cn(
                  'px-2.5 py-1 rounded-lg capitalize font-medium cursor-pointer',
                  filter === tab
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : 'text-[var(--cc-text-muted)] hover:cc-muted'
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredConversations.length === 0 ? (
            <div className="text-center py-12 px-4 text-xs text-[var(--cc-text-muted)] space-y-2">
              <p>No conversations in this view.</p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="text-emerald-500 font-semibold hover:underline cursor-pointer"
              >
                Start an encrypted chat
              </button>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const other =
                conv.type === 'DIRECT'
                  ? conv.members.find((m) => m.userId !== user.id)?.user
                  : null;
              const title = conv.type === 'GROUP' ? conv.name || 'Encrypted Group' : other?.displayName || 'Chat';
              const livePresence = other ? onlineMap[other.id] : null;
              const isOnline = other ? livePresence?.online ?? other.online : false;
              const activeTyping = Object.entries(typingMap[conv.id] ?? {}).some(
                ([uid, t]) => t && uid !== user.id
              );

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedConversationId(conv.id)}
                  className={cn(
                    'w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition cursor-pointer',
                    selectedConversationId === conv.id
                      ? 'bg-emerald-500/15 border border-emerald-500/25'
                      : 'hover:bg-[var(--cc-surface-muted)] border border-transparent'
                  )}
                >
                  <div className="relative w-10 h-10 rounded-full bg-emerald-600/20 border border-emerald-500/30 flex items-center justify-center font-bold text-xs text-emerald-500 shrink-0">
                    {conv.type === 'GROUP' ? (
                      <UsersRound className="w-4 h-4" />
                    ) : (
                      title.slice(0, 2).toUpperCase()
                    )}
                    {isOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--cc-surface)]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{title}</span>
                      {conv.unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--cc-text-muted)] truncate mt-0.5">
                      {activeTyping
                        ? 'typing...'
                        : conv.type === 'GROUP'
                        ? `${conv.members.length} members · Epoch ${conv.currentKeyEpoch}`
                        : isOnline
                        ? 'Online · E2EE'
                        : other?.statusText || 'Encrypted'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Main Chat Stage */}
      {selectedConv ? (
        <main className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <header className="h-16 px-4 border-b border-[var(--cc-border)] bg-[var(--cc-surface)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedConversationId(null)}
                className="md:hidden p-2 rounded-xl cc-muted cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h2 className="text-sm font-bold truncate">
                  {selectedConv.type === 'GROUP'
                    ? selectedConv.name
                    : peerMember?.displayName || 'Conversation'}
                </h2>
                <p className="text-[11px] text-[var(--cc-text-muted)] truncate">
                  {selectedConv.type === 'GROUP'
                    ? `Encrypted Group · Key Epoch #${selectedConv.currentKeyEpoch}`
                    : (onlineMap[peerMember?.id ?? '']?.online ?? peerMember?.online)
                    ? 'Online · AES-256-GCM'
                    : 'Offline · Messages queued encrypted'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMsgSearchOpen((s) => !s);
                  setMsgSearch('');
                }}
                title="Local decrypted search"
                className="p-2 rounded-xl cc-muted hover:text-emerald-500 cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>

              {selectedConv.type === 'DIRECT' && peerMember && (
                <button
                  type="button"
                  onClick={() => setSafetyOpen(true)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer',
                    peerKeyChanged
                      ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                      : peerVerifiedFp
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                      : 'cc-muted border-[var(--cc-border)] text-[var(--cc-text-muted)]'
                  )}
                >
                  {peerKeyChanged ? (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  ) : peerVerifiedFp ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldQuestion className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {peerKeyChanged ? 'Key Changed' : peerVerifiedFp ? 'Verified' : 'Verify Keys'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setInfoPanelOpen((o) => !o)}
                title="Inspector & Conversation Info"
                className={cn(
                  'p-2 rounded-xl border text-xs cursor-pointer',
                  infoPanelOpen
                    ? 'bg-teal-500/15 border-teal-500/30 text-teal-400'
                    : 'cc-muted border-[var(--cc-border)]'
                )}
              >
                <Database className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Local Message Search Bar */}
          {msgSearchOpen && (
            <div className="px-4 py-2 border-b border-[var(--cc-border)] cc-muted flex items-center gap-2 text-xs">
              <Search className="w-3.5 h-3.5 text-emerald-500" />
              <input
                type="text"
                autoFocus
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
                placeholder="Search decrypted messages locally (client-side only)..."
                className="flex-1 bg-transparent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setMsgSearchOpen(false);
                  setMsgSearch('');
                }}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pinned Banner */}
          {pinnedMessages.length > 0 && (
            <div className="px-4 py-2 border-b border-[var(--cc-border)] bg-emerald-500/5 text-xs flex items-center gap-2">
              <Pin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate font-medium">
                Pinned: {pinnedMessages[pinnedMessages.length - 1]?.text}
              </span>
            </div>
          )}

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
            {loadingMsgs ? (
              <div className="space-y-3 py-6">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 w-2/3 rounded-2xl cc-muted animate-pulse" />
                ))}
              </div>
            ) : activeMessages.length === 0 ? (
              <div className="text-center py-14 text-xs text-[var(--cc-text-muted)]">
                No messages yet. All payloads are encrypted in your browser before sending.
              </div>
            ) : (
              activeMessages.map((msg) => {
                const isOwn = msg.senderId === user.id;
                const isDeleted = Boolean(msg.deletedAt);
                const att = msg.attachment;
                const previewUrl = att ? previewUrls[att.attachmentId] : undefined;

                return (
                  <div
                    key={msg.id}
                    className={cn('group flex flex-col', isOwn ? 'items-end' : 'items-start')}
                  >
                    <div className="flex items-end gap-1.5 max-w-[85%] sm:max-w-[70%]">
                      {isOwn && !isDeleted && (
                        <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-1 pb-1">
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            title="Reply"
                            className="p-1 rounded-lg cc-card cursor-pointer"
                          >
                            <Reply className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsg(msg);
                              setDraft(msg.text);
                            }}
                            title="Edit"
                            className="p-1 rounded-lg cc-card cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              apiFetch(`/messages/${msg.id}/pin`, { method: 'PATCH' })
                            }
                            title="Pin"
                            className="p-1 rounded-lg cc-card cursor-pointer"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/messages/${msg.id}`, { method: 'DELETE' });
                              pushToast(
                                'Deleted on server. Note: recipients may still retain local copies.',
                                'info'
                              );
                            }}
                            title="Delete"
                            className="p-1 rounded-lg cc-card text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      <div
                        onClick={() => {
                          setInspectedMsg(msg);
                          setInfoPanelOpen(true);
                        }}
                        className={cn(
                          'rounded-2xl px-3.5 py-2.5 text-sm cursor-pointer transition',
                          isOwn
                            ? 'bg-emerald-600 text-white rounded-br-sm'
                            : 'cc-card rounded-bl-sm',
                          inspectedMsg?.id === msg.id ? 'ring-2 ring-teal-400' : ''
                        )}
                      >
                        {selectedConv.type === 'GROUP' && !isOwn && (
                          <p className="text-[11px] font-semibold text-emerald-500 mb-0.5">
                            {msg.sender.displayName}
                          </p>
                        )}

                        {msg.replyPreview && !isDeleted && (
                          <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-black/15 border-l-2 border-emerald-300 text-[11px] opacity-90 truncate">
                            {msg.replyPreview}
                          </div>
                        )}

                        {msg.decryptError ? (
                          <div className="flex items-center gap-1.5 text-xs text-rose-300">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>{msg.decryptError}</span>
                          </div>
                        ) : (
                          <>
                            {att && !isDeleted && (
                              <div className="mb-2">
                                {previewUrl && att.mimeType.startsWith('image/') ? (
                                  <img
                                    src={previewUrl}
                                    alt={att.originalName}
                                    className="max-h-56 rounded-xl border border-black/20"
                                  />
                                ) : previewUrl && att.mimeType.startsWith('audio/') ? (
                                  <audio controls src={previewUrl} className="max-w-full" />
                                ) : previewUrl && att.mimeType.startsWith('video/') ? (
                                  <video controls src={previewUrl} className="max-h-56 rounded-xl" />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDownloadOrPreviewAttachment(att);
                                    }}
                                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/15 hover:bg-black/25 text-left text-xs w-full cursor-pointer"
                                  >
                                    <FileText className="w-4 h-4 shrink-0" />
                                    <div className="flex-1 min-w-0">
                                      <p className="font-medium truncate">{att.originalName}</p>
                                      <p className="text-[10px] opacity-80">
                                        {formatBytes(att.originalSize)} · Click to decrypt
                                      </p>
                                    </div>
                                    <Download className="w-4 h-4 shrink-0" />
                                  </button>
                                )}
                              </div>
                            )}

                            <p
                              className={cn(
                                'whitespace-pre-wrap break-words leading-relaxed',
                                isDeleted ? 'italic opacity-70 text-xs' : ''
                              )}
                            >
                              {msg.text}
                            </p>
                          </>
                        )}

                        <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] opacity-75">
                          <Lock className="w-2.5 h-2.5" />
                          {msg.editedAt && <span>edited ·</span>}
                          <span>{formatTime(msg.createdAt)}</span>
                          {isOwn && (
                            <span>
                              {msg.receipts.some((r) => r.status === 'READ') ? (
                                <CheckCheck className="w-3.5 h-3.5 text-teal-200" />
                              ) : msg.receipts.some((r) => r.status === 'DELIVERED') ? (
                                <CheckCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {!isOwn && !isDeleted && (
                        <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-1 pb-1">
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            title="Reply"
                            className="p-1 rounded-lg cc-card cursor-pointer"
                          >
                            <Reply className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReactionTargetId(reactionTargetId === msg.id ? null : msg.id)
                            }
                            title="React"
                            className="p-1 rounded-lg cc-card cursor-pointer"
                          >
                            <Smile className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReportTarget(msg)}
                            title="Report abuse"
                            className="p-1 rounded-lg cc-card text-amber-400 cursor-pointer"
                          >
                            <Flag className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Reaction Picker */}
                    {reactionTargetId === msg.id && (
                      <div className="mt-1 flex gap-1 cc-card px-2 py-1 rounded-full shadow-lg">
                        {REACTION_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleReact(msg, emoji)}
                            className="hover:scale-125 transition px-1 cursor-pointer"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Decrypted Reaction Badges */}
                    {msg.decryptedReactions.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {msg.decryptedReactions.map((r, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full cc-card text-xs shadow-sm"
                          >
                            {r.emoji}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          {/* Reply / Edit / File Pending Bar */}
          {(replyTo || editingMsg || pendingFile || uploadProgress !== null) && (
            <div className="px-4 py-2 border-t border-[var(--cc-border)] cc-muted text-xs flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                {editingMsg && (
                  <span className="text-emerald-500 font-medium">
                    Editing encrypted message: {editingMsg.text}
                  </span>
                )}
                {replyTo && (
                  <span className="text-teal-500 font-medium truncate block">
                    Replying to: {replyTo.text}
                  </span>
                )}
                {pendingFile && (
                  <span className="font-medium truncate block">
                    Attachment ready for client encryption: {pendingFile.name} (
                    {formatBytes(pendingFile.size)})
                  </span>
                )}
                {uploadProgress !== null && (
                  <div className="w-full h-1.5 rounded-full bg-slate-700 mt-1 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(null);
                  setEditingMsg(null);
                  setPendingFile(null);
                }}
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 border-t border-[var(--cc-border)] bg-[var(--cc-surface)] flex items-end gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = '';
                if (file) setPendingFile(file);
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Encrypt & attach file"
              className="p-2.5 rounded-xl cc-muted hover:text-emerald-500 cursor-pointer shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleVoiceRecording}
              title={recording ? 'Stop voice note' : 'Record encrypted voice message'}
              className={cn(
                'p-2.5 rounded-xl cursor-pointer shrink-0',
                recording
                  ? 'bg-rose-500/20 text-rose-400 animate-pulse'
                  : 'cc-muted hover:text-emerald-500'
              )}
            >
              {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <textarea
              rows={1}
              value={draft}
              onChange={(e) => handleDraftTyping(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Write an encrypted message..."
              className="flex-1 max-h-28 px-3.5 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500 resize-none"
            />

            <button
              type="submit"
              disabled={!draft.trim() && !pendingFile}
              className="p-2.5 sm:px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">{editingMsg ? 'Save' : 'Send'}</span>
            </button>
          </form>
        </main>
      ) : (
        <main className="hidden md:flex flex-1 flex-col items-center justify-center p-8 text-center">
          <Lock className="w-12 h-12 text-emerald-500/80 mb-4" />
          <h2 className="text-lg font-bold">Select a Conversation</h2>
          <p className="text-xs text-[var(--cc-text-muted)] max-w-sm mt-1.5 leading-relaxed">
            Choose a direct chat or encrypted group from the sidebar, or start a new conversation.
          </p>
        </main>
      )}

      {/* Right Context & Ciphertext Inspector Panel */}
      {selectedConv && infoPanelOpen && (
        <aside className="w-80 border-l border-[var(--cc-border)] bg-[var(--cc-surface)] flex flex-col shrink-0 overflow-y-auto p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-[var(--cc-border)] pb-3">
            <span className="font-semibold">Encryption &amp; Controls</span>
            <button
              type="button"
              onClick={() => setInfoPanelOpen(false)}
              className="cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await apiFetch(`/conversations/${selectedConv.id}/preferences`, {
                  method: 'PATCH',
                  body: JSON.stringify({ isArchived: !selectedConv.isArchived }),
                });
                refetchConversations();
              }}
              className="flex-1 py-2 px-2.5 rounded-xl cc-muted font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              {selectedConv.isArchived ? 'Unarchive' : 'Archive'}
            </button>
            <button
              type="button"
              onClick={async () => {
                await apiFetch(`/conversations/${selectedConv.id}/preferences`, {
                  method: 'PATCH',
                  body: JSON.stringify({ isMuted: !selectedConv.isMuted }),
                });
                refetchConversations();
              }}
              className="flex-1 py-2 px-2.5 rounded-xl cc-muted font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BellOff className="w-3.5 h-3.5" />
              {selectedConv.isMuted ? 'Unmute' : 'Mute'}
            </button>
          </div>

          {selectedConv.type === 'GROUP' && (
            <div className="cc-muted rounded-xl p-3 space-y-2">
              <p className="font-semibold">
                Group Members ({selectedConv.members.length}) · Epoch #{selectedConv.currentKeyEpoch}
              </p>
              <div className="space-y-1.5">
                {selectedConv.members.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {m.user.displayName} ({m.role})
                    </span>
                    {selectedConv.myRole === 'ADMIN' && m.userId !== user.id && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!deviceKeys || !publicKey) return;
                          const remaining = selectedConv.members.filter(
                            (x) => x.userId !== m.userId && x.user.activePublicKey
                          );
                          const newEpoch = selectedConv.currentKeyEpoch + 1;
                          const { rawGroupKeyBase64 } = await generateGroupEpochKey();
                          const envelopes = await Promise.all(
                            remaining.map(async (rem) => {
                              const wrapped = await wrapGroupKeyForPeer({
                                rawGroupKeyBase64,
                                myEcdhPrivateKey: deviceKeys.ecdhPrivateKey,
                                peerEcdhPublicJwk: rem.user.activePublicKey!.ecdhPublicJwk,
                                conversationId: selectedConv.id,
                                epoch: newEpoch,
                                recipientUserId: rem.userId,
                              });
                              return {
                                recipientUserId: rem.userId,
                                senderPublicKeyId: publicKey.id,
                                ...wrapped,
                              };
                            })
                          );
                          await apiFetch(`/conversations/groups/${selectedConv.id}/members`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              removeUserIds: [m.userId],
                              addUserIds: [],
                              newKeyEpoch: newEpoch,
                              keyEnvelopes: envelopes,
                            }),
                          });
                          refetchConversations();
                          pushToast('Member removed and group key rotated', 'success');
                        }}
                        className="text-rose-400 hover:underline text-[11px] cursor-pointer"
                      >
                        Remove &amp; Rotate
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {inspectedMsg ? (
            <div className="space-y-2 font-mono text-[11px]">
              <p className="font-sans font-semibold text-xs">Selected Ciphertext Record</p>
              <div className="p-2.5 rounded-xl cc-muted break-all">
                <span className="text-[10px] text-[var(--cc-text-muted)] block">Nonce (IV)</span>
                {inspectedMsg.nonce}
              </div>
              <div className="p-2.5 rounded-xl cc-muted break-all">
                <span className="text-[10px] text-[var(--cc-text-muted)] block">AAD</span>
                {inspectedMsg.aad}
              </div>
              <div className="p-2.5 rounded-xl cc-muted break-all text-amber-400">
                <span className="text-[10px] text-[var(--cc-text-muted)] block">
                  PostgreSQL Ciphertext
                </span>
                {inspectedMsg.ciphertext.slice(0, 180)}
                {inspectedMsg.ciphertext.length > 180 ? '...' : ''}
              </div>
              <div className="p-2.5 rounded-xl cc-muted">
                <span className="text-[10px] text-[var(--cc-text-muted)] block">
                  ECDSA Signature Status
                </span>
                <span className={inspectedMsg.signatureValid ? 'text-emerald-500' : 'text-rose-400'}>
                  {inspectedMsg.signatureValid ? 'Verified ✓' : 'Invalid ✗'}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-[var(--cc-text-muted)]">
              Click any message bubble to inspect the encrypted PostgreSQL payload and signature.
            </p>
          )}
        </aside>
      )}

      {/* Safety Number Modal */}
      {safetyOpen && peerMember && peerMember.activePublicKey && deviceKeys && (
        <SafetyNumberModal
          myUser={{
            id: user.id,
            ecdhPublicJwk: deviceKeys.ecdhPublicJwk,
            ecdsaPublicJwk: deviceKeys.ecdsaPublicJwk,
            fingerprint: deviceKeys.fingerprint,
          }}
          peerUser={{
            id: peerMember.id,
            displayName: peerMember.displayName,
            username: peerMember.username,
            ecdhPublicJwk: peerMember.activePublicKey.ecdhPublicJwk,
            ecdsaPublicJwk: peerMember.activePublicKey.ecdsaPublicJwk,
            fingerprint: peerMember.activePublicKey.fingerprint,
          }}
          verifiedFingerprint={peerVerifiedFp}
          onVerifyToggle={async (verified) => {
            const fp = verified ? peerMember.activePublicKey!.fingerprint : null;
            await apiFetch(`/contacts/${peerMember.id}/verify`, {
              method: 'POST',
              body: JSON.stringify({ verified, fingerprint: fp }),
            });
            await saveLocalPeerTrust(user.id, peerMember.id, fp);
            setVerifiedMap((prev) => ({ ...prev, [peerMember.id]: fp }));
            pushToast(verified ? 'Key fingerprint verified' : 'Verification cleared', 'success');
          }}
          onClose={() => setSafetyOpen(false)}
        />
      )}

      {/* New Direct Chat Modal */}
      {newChatOpen && (
        <NewDirectChatModal
          onSelectUser={async (peerId) => {
            const { conversation } = await apiFetch<{ conversation: { id: string } }>(
              '/conversations/direct',
              {
                method: 'POST',
                body: JSON.stringify({ peerId }),
              }
            );
            setNewChatOpen(false);
            await refetchConversations();
            setSelectedConversationId(conversation.id);
          }}
          onClose={() => setNewChatOpen(false)}
        />
      )}

      {/* New Encrypted Group Modal */}
      {newGroupOpen && deviceKeys && publicKey && (
        <NewGroupModal
          myUserId={user.id}
          myPublicKeyId={publicKey.id}
          myEcdhPrivateKey={deviceKeys.ecdhPrivateKey}
          myEcdhPublicJwk={deviceKeys.ecdhPublicJwk}
          onCreated={async (convId) => {
            setNewGroupOpen(false);
            await refetchConversations();
            setSelectedConversationId(convId);
            pushToast('Encrypted group created with Epoch #1 key', 'success');
          }}
          onClose={() => setNewGroupOpen(false)}
        />
      )}

      {/* Abuse Report Modal */}
      {reportTarget && (
        <AbuseReportModal
          message={reportTarget}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setReportTarget(null);
            pushToast('Abuse report submitted', 'success');
          }}
        />
      )}
    </div>
  );
}

function NewDirectChatModal({
  onSelectUser,
  onClose,
}: {
  onSelectUser: (peerId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const { data } = useQuery({
    queryKey: ['users-search', q],
    queryFn: () =>
      apiFetch<{ users: MemberUser[] }>(`/users/search?q=${encodeURIComponent(q)}`),
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md cc-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Start Encrypted Direct Chat</h3>
          <button type="button" onClick={onClose} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by username or display name..."
          className="w-full px-3.5 py-2 rounded-xl cc-muted border border-[var(--cc-border)] text-xs"
        />
        <div className="max-h-64 overflow-y-auto space-y-1.5">
          {(data?.users ?? []).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => onSelectUser(u.id)}
              className="w-full flex items-center justify-between p-2.5 rounded-xl hover:cc-muted text-left text-xs cursor-pointer"
            >
              <div>
                <p className="font-semibold">{u.displayName}</p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">@{u.username}</p>
              </div>
              <UserPlus className="w-4 h-4 text-emerald-500" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function NewGroupModal({
  myUserId,
  myPublicKeyId,
  myEcdhPrivateKey,
  myEcdhPublicJwk,
  onCreated,
  onClose,
}: {
  myUserId: string;
  myPublicKeyId: string;
  myEcdhPrivateKey: CryptoKey;
  myEcdhPublicJwk: PublicEcJwk;
  onCreated: (conversationId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const { data } = useQuery({
    queryKey: ['users-search-group'],
    queryFn: () => apiFetch<{ users: MemberUser[] }>('/users/search?q='),
  });

  async function handleCreate() {
    if (!name.trim() || selectedIds.length === 0) return;
    setCreating(true);
    try {
      const { rawGroupKeyBase64 } = await generateGroupEpochKey();
      const tempConvId = crypto.randomUUID();
      const allUsers = data?.users ?? [];
      const recipients = [
        { userId: myUserId, ecdhPublicJwk: myEcdhPublicJwk },
        ...selectedIds
          .map((id) => allUsers.find((u) => u.id === id))
          .filter((u): u is MemberUser => Boolean(u?.activePublicKey))
          .map((u) => ({ userId: u.id, ecdhPublicJwk: u.activePublicKey!.ecdhPublicJwk })),
      ];

      const keyEnvelopes = await Promise.all(
        recipients.map(async (r) => {
          const wrapped = await wrapGroupKeyForPeer({
            rawGroupKeyBase64,
            myEcdhPrivateKey,
            peerEcdhPublicJwk: r.ecdhPublicJwk,
            conversationId: tempConvId,
            epoch: 1,
            recipientUserId: r.userId,
          });
          return {
            recipientUserId: r.userId,
            senderPublicKeyId: myPublicKeyId,
            ...wrapped,
          };
        })
      );

      // Note: wrapGroupKeyForPeer uses conversationId as context salt; server returns real ID.
      // We immediately unwrap or distribute real envelopes after creation in Group Management or store by real ID.
      const res = await apiFetch<{ conversation: { id: string } }>('/conversations/groups', {
        method: 'POST',
        body: JSON.stringify({
          id: tempConvId,
          name: name.trim(),
          memberIds: selectedIds,
          keyEnvelopes,
        }),
      });

      const groupCryptoKey = await importGroupEpochKey(rawGroupKeyBase64);
      await saveGroupEpochKey(res.conversation.id, 1, groupCryptoKey);
      await onCreated(res.conversation.id);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md cc-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Create Encrypted Group</h3>
          <button type="button" onClick={onClose} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Group name (e.g. Capstone Security Team)"
          className="w-full px-3.5 py-2 rounded-xl cc-muted border border-[var(--cc-border)] text-xs"
        />
        <div className="max-h-56 overflow-y-auto space-y-1">
          {(data?.users ?? []).map((u) => {
            const checked = selectedIds.includes(u.id);
            return (
              <label
                key={u.id}
                className="flex items-center justify-between p-2 rounded-xl hover:cc-muted text-xs cursor-pointer"
              >
                <span>
                  {u.displayName} <span className="text-[var(--cc-text-muted)]">@{u.username}</span>
                </span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setSelectedIds((prev) =>
                      checked ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                    )
                  }
                />
              </label>
            );
          })}
        </div>
        <button
          type="button"
          disabled={creating || !name.trim() || selectedIds.length === 0}
          onClick={handleCreate}
          className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
        >
          {creating ? 'Wrapping Group Keys...' : 'Create Encrypted Group'}
        </button>
      </div>
    </div>
  );
}

function AbuseReportModal({
  message,
  onClose,
  onSubmitted,
}: {
  message: DecryptedMessage;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [reason, setReason] = useState('');
  const [disclose, setDisclose] = useState(false);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await apiFetch('/reports', {
            method: 'POST',
            body: JSON.stringify({
              reportedUserId: message.senderId,
              conversationId: message.conversationId,
              messageId: message.id,
              reason,
              ...(disclose ? { disclosedPlaintext: message.text } : {}),
            }),
          });
          onSubmitted();
        }}
        className="w-full max-w-md cc-card rounded-2xl p-5 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Submit Abuse Report</h3>
          <button type="button" onClick={onClose} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <textarea
          required
          minLength={5}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Describe why you are reporting this message..."
          className="w-full p-3 rounded-xl cc-muted border border-[var(--cc-border)] min-h-24"
        />
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={disclose}
            onChange={(e) => setDisclose(e.target.checked)}
          />
          <span className="text-[var(--cc-text-muted)]">
            Explicitly disclose this decrypted message text to moderators (otherwise admins only
            see metadata).
          </span>
        </label>
        <button
          type="submit"
          className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-semibold cursor-pointer"
        >
          Submit Report
        </button>
      </form>
    </div>
  );
}
