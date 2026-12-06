'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { PublicEcJwk } from '@cipherchat/crypto';
import { AppShell } from '@/components/AppShell';
import { SafetyNumberModal } from '@/components/SafetyNumberModal';
import { apiFetch } from '@/lib/api';
import { saveLocalPeerTrust } from '@/lib/keyStore';
import { useAppStore } from '@/stores/useAppStore';

interface VerifyPeerItem {
  peerId: string;
  verifiedKeyFp: string | null;
  keyChanged: boolean;
  peer: {
    id: string;
    username: string;
    displayName: string;
    activePublicKey: {
      ecdhPublicJwk: PublicEcJwk;
      ecdsaPublicJwk: PublicEcJwk;
      fingerprint: string;
    } | null;
  };
}

export default function VerifyKeysPage() {
  const user = useAppStore((s) => s.user);
  const deviceKeys = useAppStore((s) => s.deviceKeys);
  const pushToast = useAppStore((s) => s.pushToast);
  const [selected, setSelected] = useState<VerifyPeerItem | null>(null);

  const { data, refetch } = useQuery({
    queryKey: ['verify-contacts'],
    queryFn: () => apiFetch<{ contacts: VerifyPeerItem[] }>('/contacts'),
    enabled: Boolean(user),
  });

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Encryption Key Verification</h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Compare 60-digit Safety Numbers with your contacts to defend against MITM key
              substitution.
            </p>
          </div>
        </div>

        <div className="cc-card rounded-2xl p-5 space-y-3 text-xs">
          {(data?.contacts ?? []).length === 0 ? (
            <p className="text-[var(--cc-text-muted)] text-center py-8">
              Add contacts from the Contacts page to verify their public key fingerprints.
            </p>
          ) : (
            data!.contacts.map((c) => (
              <div
                key={c.peerId}
                className="p-4 rounded-xl cc-muted flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{c.peer.displayName}</span>
                    {c.keyChanged ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 text-[10px]">
                        <ShieldAlert className="w-3 h-3" /> Key Changed
                      </span>
                    ) : c.verifiedKeyFp ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px]">
                        <ShieldCheck className="w-3 h-3" /> Verified
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-400">Unverified</span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-[var(--cc-text-muted)] truncate mt-0.5">
                    @{c.peer.username} · {c.peer.activePublicKey?.fingerprint || 'No active key'}
                  </p>
                </div>

                {c.peer.activePublicKey && (
                  <button
                    type="button"
                    onClick={() => setSelected(c)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-semibold cursor-pointer shrink-0"
                  >
                    Compare Safety Number
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {selected && selected.peer.activePublicKey && user && deviceKeys && (
          <SafetyNumberModal
            myUser={{
              id: user.id,
              ecdhPublicJwk: deviceKeys.ecdhPublicJwk,
              ecdsaPublicJwk: deviceKeys.ecdsaPublicJwk,
              fingerprint: deviceKeys.fingerprint,
            }}
            peerUser={{
              id: selected.peer.id,
              displayName: selected.peer.displayName,
              username: selected.peer.username,
              ecdhPublicJwk: selected.peer.activePublicKey.ecdhPublicJwk,
              ecdsaPublicJwk: selected.peer.activePublicKey.ecdsaPublicJwk,
              fingerprint: selected.peer.activePublicKey.fingerprint,
            }}
            verifiedFingerprint={selected.verifiedKeyFp}
            onVerifyToggle={async (verified) => {
              const fp = verified ? selected.peer.activePublicKey!.fingerprint : null;
              await apiFetch(`/contacts/${selected.peerId}/verify`, {
                method: 'POST',
                body: JSON.stringify({ verified, fingerprint: fp }),
              });
              await saveLocalPeerTrust(user.id, selected.peerId, fp);
              refetch();
              setSelected(null);
              pushToast(verified ? 'Safety Number verified' : 'Verification cleared', 'success');
            }}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </AppShell>
  );
}
