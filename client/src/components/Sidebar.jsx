import { useMemo, useState } from 'react';
import {
  KeyRound,
  Lock,
  LogOut,
  MessageSquareLock,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

const AVATAR_GRADIENTS = [
  'from-emerald-500 to-teal-600',
  'from-cyan-500 to-blue-600',
  'from-violet-500 to-purple-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-indigo-500 to-sky-600',
];

export function getAvatarGradient(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

export function getInitials(name) {
  return (name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

function formatLastSeen(ts) {
  if (!ts) return 'Offline';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function Sidebar({
  currentUser,
  users,
  selectedPeerId,
  onSelectPeer,
  onRefreshUsers,
  onOpenProfileModal,
  onLogout,
  typingPeers,
  trustMap,
  connected,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'online' | 'unread'
  const [refreshing, setRefreshing] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'online' && !u.online) return false;
      if (filter === 'unread' && !(u.unreadCount > 0)) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.bio || '').toLowerCase().includes(q)
      );
    });
  }, [users, query, filter]);

  const onlineCount = useMemo(() => users.filter((u) => u.online).length, [users]);
  const unreadTotal = useMemo(
    () => users.reduce((acc, u) => acc + (u.unreadCount || 0), 0),
    [users]
  );

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onRefreshUsers();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div
      className={`${
        selectedPeerId ? 'hidden md:flex' : 'flex'
      } w-full md:w-[22.5rem] border-r border-slate-800/80 bg-[#0a0f1d] shrink-0`}
    >
      {/* Slim App Navigation Rail */}
      <nav className="w-14 border-r border-slate-800/80 bg-[#070b15] flex flex-col items-center justify-between py-4 shrink-0">
        <div className="flex flex-col items-center gap-3">
          <div
            title="CipherChat E2EE"
            className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center shadow-md shadow-emerald-500/20"
          >
            <Lock className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>

          <button
            type="button"
            title="Encrypted Chats"
            className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center justify-center cursor-pointer"
          >
            <MessageSquareLock className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenProfileModal('keys')}
            title="My Cryptographic Keys"
            className="w-9 h-9 rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 flex items-center justify-center transition cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenProfileModal('profile')}
            title="Edit Profile & Bio"
            className="w-9 h-9 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 flex items-center justify-center transition cursor-pointer"
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onLogout}
          title="Lock Keys & Sign Out"
          className="w-9 h-9 rounded-xl text-slate-400 hover:text-red-300 hover:bg-red-500/10 flex items-center justify-center transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </nav>

      {/* Contacts Column */}
      <aside className="flex-1 flex flex-col min-w-0">
        {/* Current User Profile Card */}
        <button
          type="button"
          onClick={() => onOpenProfileModal('profile')}
          className="p-4 border-b border-slate-800/80 flex items-center justify-between gap-3 hover:bg-slate-900/50 transition text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`relative w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarGradient(
                currentUser.username
              )} flex items-center justify-center font-bold text-xs text-white shrink-0 shadow`}
            >
              {getInitials(currentUser.displayName)}
              <span
                title={connected ? 'Real-time Socket Connected' : 'Reconnecting...'}
                className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#0a0f1d] ${
                  connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                }`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{currentUser.displayName}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {currentUser.bio || 'Encrypted & Ready'}
              </p>
            </div>
          </div>

          <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono text-[10px] text-emerald-400 shrink-0">
            {currentUser.keyFingerprint.slice(0, 6)}
          </span>
        </button>

        {/* Search + Filter Pills */}
        <div className="p-3 border-b border-slate-800/70 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search contacts..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950/90 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              title="Refresh contacts"
              className="p-2 rounded-xl bg-slate-950/90 border border-slate-800 text-slate-400 hover:text-emerald-400 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            <FilterPill active={filter === 'all'} onClick={() => setFilter('all')}>
              All ({users.length})
            </FilterPill>
            <FilterPill active={filter === 'online'} onClick={() => setFilter('online')}>
              Online ({onlineCount})
            </FilterPill>
            <FilterPill active={filter === 'unread'} onClick={() => setFilter('unread')}>
              Unread ({unreadTotal})
            </FilterPill>
          </div>
        </div>

        {/* Contact List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredUsers.length === 0 ? (
            <div className="text-center py-12 px-4">
              <Lock className="w-8 h-8 text-slate-700 mx-auto mb-2.5" />
              <p className="text-xs text-slate-400 leading-relaxed">
                {users.length === 0
                  ? 'No other users registered yet. Open an Incognito window to create a second account.'
                  : 'No contacts match this filter.'}
              </p>
            </div>
          ) : (
            filteredUsers.map((peer) => {
              const selected = peer.id === selectedPeerId;
              const isTyping = Boolean(typingPeers[peer.id]);
              const trust = trustMap[peer.id];
              const keyChanged = trust?.verified && trust.fingerprint !== peer.keyFingerprint;

              return (
                <button
                  key={peer.id}
                  type="button"
                  onClick={() => onSelectPeer(peer.id)}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-2xl text-left transition cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-r from-emerald-500/15 to-cyan-500/10 border border-emerald-500/30 shadow-sm'
                      : 'hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  <div
                    className={`relative w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarGradient(
                      peer.username
                    )} flex items-center justify-center font-semibold text-xs text-white shrink-0`}
                  >
                    {getInitials(peer.displayName)}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#0a0f1d] ${
                        peer.online ? 'bg-emerald-400' : 'bg-slate-600'
                      }`}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-100 truncate flex items-center gap-1.5">
                        {peer.displayName}
                        {keyChanged ? (
                          <ShieldAlert
                            className="w-3.5 h-3.5 text-red-400 shrink-0"
                            title="Key changed!"
                          />
                        ) : trust?.verified ? (
                          <ShieldCheck
                            className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                            title="Verified Safety Number"
                          />
                        ) : null}
                      </span>

                      {peer.unreadCount > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-bold">
                          {peer.unreadCount}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {peer.online ? 'Online' : formatLastSeen(peer.lastSeen)}
                        </span>
                      )}
                    </div>

                    <p className="text-xs truncate mt-0.5">
                      {isTyping ? (
                        <span className="text-emerald-400 font-medium">typing...</span>
                      ) : (
                        <span className="text-slate-400/90">
                          {peer.bio || `@${peer.username}`}
                        </span>
                      )}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

function FilterPill({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
        active
          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
          : 'bg-slate-900/70 text-slate-400 border border-slate-800/80 hover:text-slate-200'
      }`}
    >
      {children}
    </button>
  );
}
