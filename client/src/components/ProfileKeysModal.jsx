import { useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck, User, X } from 'lucide-react';

export function ProfileKeysModal({ user, initialTab = 'profile', onSaveProfile, onClose, onNotify }) {
  const [tab, setTab] = useState(initialTab);
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [bio, setBio] = useState(user.bio || 'Encrypted & Ready');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSaveProfile({ displayName: displayName.trim(), bio: bio.trim() });
      onNotify?.('Profile updated');
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  }

  async function copyText(label, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      onNotify?.(`${label} copied`);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      onNotify?.('Clipboard unavailable');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Account &amp; Cryptographic Identity</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4 flex gap-2 border-b border-slate-800">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`pb-3 px-2 text-xs font-semibold border-b-2 transition inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'profile'
                ? 'border-emerald-500 text-emerald-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => setTab('keys')}
            className={`pb-3 px-2 text-xs font-semibold border-b-2 transition inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'keys'
                ? 'border-emerald-500 text-emerald-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Public Keys &amp; Protocol
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto">
          {tab === 'profile' ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Username</label>
                <input
                  type="text"
                  disabled
                  value={`@${user.username}`}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-400 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Status Bio
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Encrypted & Ready"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-emerald-300">Runtime Private Keys Active</p>
                  <p className="text-[11px] text-emerald-200/75 mt-0.5">
                    Stored as non-extractable Web Crypto handles in IndexedDB. Never transmitted.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[10px]">
                  NON-EXTRACTABLE
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                    Identity Key Fingerprint (SHA-256)
                  </span>
                  <span className="font-mono text-cyan-300 text-xs">{user.keyFingerprint}</span>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('Fingerprint', user.keyFingerprint)}
                  className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
                >
                  {copiedKey === 'Fingerprint' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <JwkBox
                title="ECDH P-256 Public Key (Key Agreement)"
                jwk={user.ecdhPublicJwk}
                copied={copiedKey === 'ECDH JWK'}
                onCopy={() => copyText('ECDH JWK', JSON.stringify(user.ecdhPublicJwk, null, 2))}
              />

              <JwkBox
                title="ECDSA P-256 Public Key (Digital Signatures)"
                jwk={user.ecdsaPublicJwk}
                copied={copiedKey === 'ECDSA JWK'}
                onCopy={() => copyText('ECDSA JWK', JSON.stringify(user.ecdsaPublicJwk, null, 2))}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function JwkBox({ title, jwk, copied, onCopy }) {
  return (
    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold text-slate-300">{title}</span>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 border border-slate-800 text-[10px] text-slate-300 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="text-[11px] font-mono text-slate-400 overflow-x-auto leading-relaxed">
        {JSON.stringify(jwk, null, 2)}
      </pre>
    </div>
  );
}
