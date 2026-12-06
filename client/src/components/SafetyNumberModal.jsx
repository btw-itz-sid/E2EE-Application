import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { computeSafetyNumber } from '../crypto/e2ee.js';

export function SafetyNumberModal({
  currentUser,
  peer,
  trustRecord,
  onToggleVerify,
  onClose,
  onNotify,
}) {
  const [safety, setSafety] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    computeSafetyNumber(currentUser, peer).then((res) => {
      if (active) setSafety(res);
    });
    return () => {
      active = false;
    };
  }, [currentUser, peer]);

  const keyChanged = trustRecord?.verified && trustRecord.fingerprint !== peer.keyFingerprint;
  const isVerified = trustRecord?.verified && !keyChanged;

  async function copySafetyNumber() {
    if (!safety) return;
    try {
      await navigator.clipboard.writeText(safety.digits);
      setCopied(true);
      onNotify?.('Safety Number copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify?.('Clipboard unavailable');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {keyChanged ? (
              <ShieldAlert className="w-5 h-5 text-red-400" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            )}
            <h2 className="text-sm font-semibold text-white">
              Verify Safety Number — {peer.displayName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {keyChanged && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              <strong>Warning:</strong> {peer.displayName}&apos;s public identity keys changed since
              you last verified them. Compare this Safety Number out-of-band before trusting new
              messages.
            </div>
          )}

          <p className="text-xs text-slate-400 leading-relaxed">
            Compare these 60 digits with <strong>{peer.displayName}</strong> via a trusted side
            channel. Identical digits guarantee your ECDH key exchange has not been intercepted.
          </p>

          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
            {!safety ? (
              <p className="text-xs text-slate-500 text-center py-6">Computing fingerprint...</p>
            ) : (
              <>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    60-Digit Safety Number
                  </span>
                  <button
                    type="button"
                    onClick={copySafetyNumber}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 border border-slate-800 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center font-mono text-sm text-emerald-300 tracking-wider">
                  {safety.blocks.map((block, idx) => (
                    <div
                      key={idx}
                      className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800/80"
                    >
                      {block}
                    </div>
                  ))}
                </div>
                <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                  <span>Short Hex:</span>
                  <span className="text-slate-200">{safety.shortHex}</span>
                </div>
              </>
            )}
          </div>

          <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1 font-mono text-[10px] text-slate-400">
            <div className="flex justify-between gap-2">
              <span>Your Key:</span>
              <span className="text-slate-200 truncate">{currentUser.keyFingerprint}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Peer Key:</span>
              <span className="text-slate-200 truncate">{peer.keyFingerprint}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="text-xs text-slate-400">
              {isVerified ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  Verified ({new Date(trustRecord.verifiedAt).toLocaleDateString()})
                </span>
              ) : (
                <span>Not yet marked verified</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onToggleVerify(!isVerified)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                isVerified
                  ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  : 'bg-emerald-600 text-white hover:bg-emerald-500'
              }`}
            >
              {isVerified ? 'Clear Verification' : 'Mark as Verified'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
