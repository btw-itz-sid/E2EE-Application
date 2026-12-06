'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { computeSafetyNumber, type PublicEcJwk } from '@cipherchat/crypto';

export function SafetyNumberModal({
  myUser,
  peerUser,
  verifiedFingerprint,
  onVerifyToggle,
  onClose,
}: {
  myUser: { id: string; ecdhPublicJwk: PublicEcJwk; ecdsaPublicJwk: PublicEcJwk; fingerprint: string };
  peerUser: {
    id: string;
    displayName: string;
    username: string;
    ecdhPublicJwk: PublicEcJwk;
    ecdsaPublicJwk: PublicEcJwk;
    fingerprint: string;
  };
  verifiedFingerprint: string | null;
  onVerifyToggle: (verified: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [safety, setSafety] = useState<{ digits: string; blocks: string[]; shortHex: string } | null>(
    null
  );
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    computeSafetyNumber(
      { id: myUser.id, ecdhPublicJwk: myUser.ecdhPublicJwk, ecdsaPublicJwk: myUser.ecdsaPublicJwk },
      {
        id: peerUser.id,
        ecdhPublicJwk: peerUser.ecdhPublicJwk,
        ecdsaPublicJwk: peerUser.ecdsaPublicJwk,
      }
    ).then((res) => {
      if (active) setSafety(res);
    });
    return () => {
      active = false;
    };
  }, [myUser, peerUser]);

  const keyChanged = Boolean(verifiedFingerprint && verifiedFingerprint !== peerUser.fingerprint);
  const isVerified = Boolean(verifiedFingerprint && !keyChanged);

  async function handleCopy() {
    if (!safety) return;
    await navigator.clipboard.writeText(safety.digits);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md cc-card rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--cc-border)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            {keyChanged ? (
              <ShieldAlert className="w-5 h-5 text-rose-500" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-500" />
            )}
            <h2 className="text-sm font-semibold">
              Key Verification — {peerUser.displayName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--cc-text-muted)] hover:cc-muted cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {keyChanged && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400">
              <strong>Public Key Changed:</strong> {peerUser.displayName}&apos;s device key
              fingerprint changed since your last verification. Re-verify out-of-band before trusting
              future messages.
            </div>
          )}

          <p className="text-[var(--cc-text-muted)] leading-relaxed">
            Compare these 60 digits with <strong>@{peerUser.username}</strong> in person or via an
            independent voice call. Matching numbers verify that neither the server nor a network
            intermediary substituted your ECDH public keys.
          </p>

          <div className="p-4 rounded-xl cc-muted border border-[var(--cc-border)]">
            {!safety ? (
              <p className="text-center py-6 text-[var(--cc-text-muted)]">
                Computing SHA-256 fingerprint...
              </p>
            ) : (
              <>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] uppercase tracking-wider text-[var(--cc-text-muted)] font-semibold">
                    60-Digit Safety Number
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md cc-card text-[10px] cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center font-mono text-sm text-emerald-500">
                  {safety.blocks.map((block, i) => (
                    <div key={i} className="py-1.5 px-2 rounded-lg cc-card">
                      {block}
                    </div>
                  ))}
                </div>
                <div className="mt-3 pt-2.5 border-t border-[var(--cc-border)] flex justify-between font-mono text-[11px]">
                  <span className="text-[var(--cc-text-muted)]">Short Hex</span>
                  <span>{safety.shortHex}</span>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[var(--cc-text-muted)]">
              {isVerified ? 'Status: Verified contact' : 'Status: Unverified'}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onVerifyToggle(!isVerified);
                } finally {
                  setSaving(false);
                }
              }}
              className={`px-4 py-2 rounded-xl font-semibold cursor-pointer transition ${
                isVerified
                  ? 'cc-muted hover:opacity-80'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {saving ? 'Saving...' : isVerified ? 'Clear Verification' : 'Mark as Verified'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
