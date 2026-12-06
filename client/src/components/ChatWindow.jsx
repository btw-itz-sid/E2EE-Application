import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Copy,
  Database,
  Download,
  FileText,
  Lock,
  Paperclip,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { base64ToBytes, bytesToBase64 } from '../crypto/e2ee.js';
import { getAvatarGradient, getInitials } from './Sidebar.jsx';

const MAX_ATTACHMENT_BYTES = 2.5 * 1024 * 1024;
const QUICK_EMOJIS = ['🔐', '👍', '❤️', '😂', '🎉', '🚀', '✅', '👀'];

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(ts) {
  const date = new Date(ts);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ChatWindow({
  currentUser,
  peer,
  messages,
  loadingMessages,
  isTyping,
  trustRecord,
  inspectorOpen,
  selectedMessageId,
  onToggleInspector,
  onSelectMessage,
  onOpenSafetyModal,
  onSendMessage,
  onDeleteMessage,
  onTypingChange,
  onBackMobile,
  onNotify,
}) {
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [sending, setSending] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);

  const endRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimerRef = useRef(null);
  const typingActiveRef = useRef(false);

  const keyChanged = Boolean(trustRecord?.verified && trustRecord.fingerprint !== peer.keyFingerprint);
  const isVerified = Boolean(trustRecord?.verified && !keyChanged);

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        (m.text && m.text.toLowerCase().includes(q)) ||
        (m.attachment?.name && m.attachment.name.toLowerCase().includes(q))
    );
  }, [messages, searchQuery]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isTyping, peer.id, searchQuery]);

  useEffect(() => {
    setDraft('');
    setAttachment(null);
    setSearchOpen(false);
    setSearchQuery('');
    setEmojiOpen(false);
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      onTypingChange(false);
    }
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  }, [peer.id, onTypingChange]);

  function handleDraftChange(value) {
    setDraft(value);
    if (value.trim().length > 0) {
      if (!typingActiveRef.current) {
        typingActiveRef.current = true;
        onTypingChange(true);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        typingActiveRef.current = false;
        onTypingChange(false);
      }, 1600);
    } else if (typingActiveRef.current) {
      typingActiveRef.current = false;
      onTypingChange(false);
    }
  }

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      onNotify?.('File too large (max 2.5 MB for encrypted transfer)', 'error');
      return;
    }
    const buf = await file.arrayBuffer();
    setAttachment({
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      dataBase64: bytesToBase64(new Uint8Array(buf)),
    });
  }

  async function submitMessage() {
    const text = draft.trim();
    if ((!text && !attachment) || sending) return;

    setSending(true);
    setEmojiOpen(false);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      onTypingChange(false);
    }

    try {
      await onSendMessage({ text, attachment });
      setDraft('');
      setAttachment(null);
    } catch (err) {
      onNotify?.(err.message || 'Failed to send encrypted message', 'error');
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  }

  function handleDownloadAttachment(att) {
    const bytes = base64ToBytes(att.dataBase64);
    const blob = new Blob([bytes], { type: att.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyText(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.('Decrypted text copied');
    } catch {
      onNotify?.('Clipboard unavailable', 'error');
    }
  }

  return (
    <section className="flex-1 flex flex-col min-w-0 bg-[#060913] relative">
      {/* Chat Header */}
      <header className="px-4 sm:px-5 py-3 border-b border-slate-800/80 bg-[#0a0f1d]/90 backdrop-blur flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            className="md:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            aria-label="Back to contacts"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div
            className={`relative w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarGradient(
              peer.username
            )} flex items-center justify-center font-bold text-xs text-white shrink-0`}
          >
            {getInitials(peer.displayName)}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#0a0f1d] ${
                peer.online ? 'bg-emerald-400' : 'bg-slate-600'
              }`}
            />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {peer.displayName}
              </h2>
              <span className="hidden sm:inline text-xs text-slate-500 font-mono">
                @{peer.username}
              </span>
            </div>
            <p className="text-xs truncate">
              {isTyping ? (
                <span className="text-emerald-400 font-medium">Typing an encrypted message...</span>
              ) : peer.online ? (
                <span className="text-emerald-400">Online · {peer.bio || 'E2EE Ready'}</span>
              ) : (
                <span className="text-slate-400">{peer.bio || 'Offline · E2EE Ready'}</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((s) => !s);
              setSearchQuery('');
            }}
            title="Search decrypted messages locally"
            className={`p-2 rounded-xl border text-xs transition cursor-pointer ${
              searchOpen
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenSafetyModal}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
              keyChanged
                ? 'bg-red-500/15 border-red-500/40 text-red-300 hover:bg-red-500/25'
                : isVerified
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20'
            }`}
          >
            {keyChanged ? (
              <>
                <ShieldAlert className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Key Changed</span>
              </>
            ) : isVerified ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Verified</span>
              </>
            ) : (
              <>
                <ShieldQuestion className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Verify Keys</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
              inspectorOpen
                ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Inspector</span>
          </button>
        </div>
      </header>

      {/* Client-side Local Search Bar */}
      {searchOpen && (
        <div className="px-5 py-2.5 bg-slate-900/80 border-b border-slate-800 flex items-center gap-2.5">
          <Search className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search decrypted messages locally (never touches server)..."
            className="flex-1 bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          {searchQuery && (
            <span className="text-[11px] text-slate-400 font-mono">
              {visibleMessages.length} match{visibleMessages.length === 1 ? '' : 'es'}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Key-Change MITM Warning Banner */}
      {keyChanged && (
        <div className="px-5 py-2.5 bg-red-500/15 border-b border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>
            <strong>Security Notice:</strong> {peer.displayName}&apos;s public key fingerprint
            changed. Verify their Safety Number before trusting new messages.
          </span>
          <button
            type="button"
            onClick={onOpenSafetyModal}
            className="px-2.5 py-1 rounded-lg bg-red-500/30 hover:bg-red-500/40 text-white font-medium shrink-0 cursor-pointer"
          >
            Check Safety Number
          </button>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-1.5 bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.04),transparent_40%)]">
        <div className="mx-auto max-w-lg my-2 px-4 py-2 rounded-2xl bg-slate-900/80 border border-slate-800/80 text-center text-[11px] text-slate-400 flex items-center justify-center gap-2">
          <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>
            End-to-end encrypted with <strong className="text-slate-200">ECDH P-256</strong> &amp;{' '}
            <strong className="text-slate-200">AES-256-GCM</strong>. Server sees only ciphertext.
          </span>
        </div>

        {loadingMessages ? (
          <div className="text-center py-14 text-xs text-slate-500">
            Decrypting conversation history locally...
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="text-center py-14 space-y-4">
            <p className="text-xs text-slate-500">
              {searchQuery
                ? 'No decrypted messages match your search.'
                : `Start an encrypted conversation with ${peer.displayName}.`}
            </p>
            {!searchQuery && (
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  'Hey! Ready to test E2EE? 🔐',
                  'Let’s verify our Safety Numbers!',
                  'Hello from CipherChat 👋',
                ].map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => onSendMessage({ text: starter, attachment: null })}
                    className="px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-xs text-slate-300 hover:text-emerald-300 transition cursor-pointer"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          visibleMessages.map((msg, idx) => {
            const isOwn = msg.senderId === currentUser.id;
            const prev = visibleMessages[idx - 1];
            const showDay =
              !prev ||
              new Date(prev.timestamp).toDateString() !== new Date(msg.timestamp).toDateString();
            const isGrouped =
              !showDay &&
              prev &&
              prev.senderId === msg.senderId &&
              msg.timestamp - prev.timestamp < 3 * 60 * 1000;
            const isInspected = selectedMessageId === msg.id;
            const isImage = msg.attachment?.mimeType?.startsWith('image/');

            return (
              <div key={msg.id}>
                {showDay && (
                  <div className="flex justify-center my-4">
                    <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-[10px] font-medium text-slate-400">
                      {formatDayLabel(msg.timestamp)}
                    </span>
                  </div>
                )}

                <div
                  className={`group flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'} ${
                    isGrouped ? 'mt-0.5' : 'mt-3'
                  }`}
                >
                  {/* Quick Hover Actions (left of own message) */}
                  {isOwn && (
                    <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-1 pb-1">
                      {msg.text && (
                        <ActionIconBtn title="Copy text" onClick={() => handleCopyText(msg.text)}>
                          <Copy className="w-3.5 h-3.5" />
                        </ActionIconBtn>
                      )}
                      <ActionIconBtn title="Inspect ciphertext" onClick={() => onSelectMessage(msg)}>
                        <Database className="w-3.5 h-3.5" />
                      </ActionIconBtn>
                      <ActionIconBtn
                        title="Delete message"
                        danger
                        onClick={() => onDeleteMessage(msg.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </ActionIconBtn>
                    </div>
                  )}

                  <div
                    onClick={() => onSelectMessage(msg)}
                    className={`max-w-[80%] sm:max-w-[68%] rounded-2xl px-3.5 py-2.5 transition cursor-pointer shadow-sm ${
                      isOwn
                        ? 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-br-sm'
                        : 'bg-slate-800/90 text-slate-100 rounded-bl-sm border border-slate-700/70'
                    } ${isInspected ? 'ring-2 ring-cyan-400' : ''}`}
                  >
                    {!msg.signatureValid || msg.plaintext === null ? (
                      <div className="flex items-center gap-1.5 text-xs text-red-200 font-medium">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>{msg.error || 'Encrypted message failed verification'}</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {msg.attachment && (
                          <div>
                            {isImage ? (
                              <img
                                src={`data:${msg.attachment.mimeType};base64,${msg.attachment.dataBase64}`}
                                alt={msg.attachment.name}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxImage(msg.attachment);
                                }}
                                className="max-h-64 rounded-xl border border-black/20 object-contain bg-black/20 cursor-zoom-in"
                              />
                            ) : (
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownloadAttachment(msg.attachment);
                                }}
                                className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition ${
                                  isOwn
                                    ? 'bg-black/20 border-white/15 hover:bg-black/30'
                                    : 'bg-slate-900/80 border-slate-700 hover:bg-slate-900'
                                }`}
                              >
                                <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
                                  <FileText className="w-4 h-4" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium truncate">{msg.attachment.name}</p>
                                  <p className="text-[10px] opacity-75">
                                    {formatBytes(msg.attachment.size)} · Encrypted File
                                  </p>
                                </div>
                                <Download className="w-4 h-4 opacity-80 shrink-0" />
                              </div>
                            )}
                          </div>
                        )}

                        {msg.text && (
                          <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                            {msg.text}
                          </p>
                        )}
                      </div>
                    )}

                    <div
                      className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                        isOwn ? 'text-emerald-100/80' : 'text-slate-400'
                      }`}
                    >
                      <Lock className="w-2.5 h-2.5" />
                      <span>{formatTime(msg.timestamp)}</span>
                      {isOwn && (
                        <span>
                          {msg.status === 'read' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-cyan-200" title="Read" />
                          ) : msg.status === 'delivered' ? (
                            <CheckCheck className="w-3.5 h-3.5" title="Delivered" />
                          ) : (
                            <Check className="w-3.5 h-3.5" title="Sent" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick Hover Actions (right of peer message) */}
                  {!isOwn && (
                    <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-1 pb-1">
                      {msg.text && (
                        <ActionIconBtn title="Copy text" onClick={() => handleCopyText(msg.text)}>
                          <Copy className="w-3.5 h-3.5" />
                        </ActionIconBtn>
                      )}
                      <ActionIconBtn title="Inspect ciphertext" onClick={() => onSelectMessage(msg)}>
                        <Database className="w-3.5 h-3.5" />
                      </ActionIconBtn>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {isTyping && (
          <div className="flex justify-start mt-3">
            <div className="px-4 py-2.5 rounded-2xl rounded-bl-sm bg-slate-800/80 border border-slate-700/60 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:300ms]" />
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Attachment Preview Pill */}
      {attachment && (
        <div className="px-4 pt-2.5 pb-1 bg-[#0a0f1d] border-t border-slate-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-200 truncate">{attachment.name}</p>
              <p className="text-[10px] text-slate-400">
                {formatBytes(attachment.size)} · Will be encrypted with AES-256-GCM before upload
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAttachment(null)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <div className="p-3 sm:p-4 border-t border-slate-800/80 bg-[#0a0f1d]/90 relative">
        {emojiOpen && (
          <div className="absolute bottom-20 left-4 p-2 rounded-2xl bg-slate-900 border border-slate-700 shadow-xl flex items-center gap-1 z-20">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  handleDraftChange(draft + emoji);
                  setEmojiOpen(false);
                }}
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-base flex items-center justify-center cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitMessage();
          }}
          className="flex items-end gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileSelect}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach encrypted file or image (max 2.5 MB)"
            className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 hover:text-emerald-400 transition cursor-pointer shrink-0"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setEmojiOpen((o) => !o)}
            title="Insert emoji"
            className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 hover:text-amber-300 transition cursor-pointer shrink-0"
          >
            <Smile className="w-4 h-4" />
          </button>

          <textarea
            rows={1}
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${peer.displayName} (Shift+Enter for newline)...`}
            className="flex-1 max-h-32 min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 resize-none"
          />

          <button
            type="submit"
            disabled={(!draft.trim() && !attachment) || sending}
            className="px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer shrink-0 shadow-md shadow-emerald-950/50"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-6"
        >
          <div className="flex items-center justify-between w-full max-w-4xl mb-3 text-xs text-slate-300">
            <span className="font-mono truncate">{lightboxImage.name}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDownloadAttachment(lightboxImage);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <img
            src={`data:${lightboxImage.mimeType};base64,${lightboxImage.dataBase64}`}
            alt={lightboxImage.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full rounded-xl shadow-2xl border border-slate-800"
          />
        </div>
      )}
    </section>
  );
}

function ActionIconBtn({ title, onClick, danger, children }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`p-1.5 rounded-lg bg-slate-900/90 border border-slate-800 transition cursor-pointer ${
        danger
          ? 'text-slate-400 hover:text-red-300 hover:border-red-500/40'
          : 'text-slate-400 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}
