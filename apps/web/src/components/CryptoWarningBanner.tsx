import { AlertTriangle } from 'lucide-react';

export function CryptoWarningBanner({ compact = false }: { compact?: boolean }) {
  return (
    <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-300 flex items-start gap-2.5">
      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      <div className="space-y-0.5 leading-relaxed">
        <p className="font-semibold text-amber-200">
          Device Key Storage &amp; Security Boundary Notice
        </p>
        {!compact && (
          <p className="text-amber-300/90">
            Private keys reside solely in this browser&apos;s IndexedDB. Clearing site storage or
            losing this device makes older encrypted messages unrecoverable. This educational E2EE
            design uses static ECDH P-256 + AES-256-GCM (not audited Signal Double Ratchet forward
            secrecy), and the server can still observe routing metadata (timestamps, participants).
          </p>
        )}
      </div>
    </div>
  );
}
