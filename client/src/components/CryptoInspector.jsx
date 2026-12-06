import { useState } from 'react';
import { CheckCircle2, Database, GitBranch, Lock, ShieldCheck, Table, X } from 'lucide-react';

export function CryptoInspector({ peer, selectedMessage, onClose }) {
  const [tab, setTab] = useState('payload'); // 'payload' | 'db' | 'flow'

  return (
    <aside className="w-full sm:w-96 border-l border-slate-800/90 bg-[#0a0f1d] flex flex-col shrink-0 absolute sm:static inset-0 z-30">
      <div className="px-4 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-cyan-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Zero-Knowledge Inspector
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="px-3 pt-2.5 flex gap-1 border-b border-slate-800/80 text-[11px]">
        <TabBtn active={tab === 'payload'} onClick={() => setTab('payload')} icon={<Lock className="w-3 h-3" />}>
          Wire Payload
        </TabBtn>
        <TabBtn active={tab === 'db'} onClick={() => setTab('db')} icon={<Table className="w-3 h-3" />}>
          Server DB View
        </TabBtn>
        <TabBtn active={tab === 'flow'} onClick={() => setTab('flow')} icon={<GitBranch className="w-3 h-3" />}>
          Protocol Flow
        </TabBtn>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {tab === 'flow' ? (
          <div className="space-y-3">
            <StepCard
              step="1"
              title="ECDH P-256 Key Agreement"
              desc={`Local ECDH private key + ${peer.displayName}'s public key derive a 256-bit shared secret.`}
            />
            <StepCard
              step="2"
              title="HKDF-SHA256 Key Derivation"
              desc="Shared secret + sorted user IDs salt produce a deterministic 256-bit AES-GCM session key."
            />
            <StepCard
              step="3"
              title="AES-256-GCM Encryption"
              desc="Message text & optional file attachment are encrypted with a fresh 96-bit IV + AAD metadata."
            />
            <StepCard
              step="4"
              title="ECDSA P-256 Digital Signature"
              desc="Sender signs (aad | iv | ciphertext) so the recipient verifies authenticity before decrypting."
            />
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 font-mono text-[10px] text-slate-400 break-all">
              Peer Key Fingerprint: <span className="text-cyan-300">{peer.keyFingerprint}</span>
            </div>
          </div>
        ) : !selectedMessage ? (
          <div className="p-6 rounded-xl bg-slate-950/60 border border-dashed border-slate-800 text-center text-slate-400 leading-relaxed">
            Click any message bubble (or its inspect icon) to view the exact encrypted payload
            relayed over Socket.IO and stored in SQLite.
          </div>
        ) : tab === 'db' ? (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-[11px] text-cyan-200 leading-relaxed">
              This is the exact row stored in SQLite <code className="font-mono">messages</code> on
              the server. Notice there is no plaintext or filename column.
            </div>
            <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden font-mono text-[10px]">
              <DbRow col="id" val={selectedMessage.id} />
              <DbRow col="sender_id" val={selectedMessage.senderId} />
              <DbRow col="recipient_id" val={selectedMessage.recipientId} />
              <DbRow col="status" val={selectedMessage.status} />
              <DbRow col="iv" val={selectedMessage.iv} />
              <DbRow
                col="ciphertext"
                val={`${selectedMessage.ciphertext.slice(0, 72)}... (${selectedMessage.ciphertext.length} chars)`}
                amber
              />
              <DbRow col="signature" val={`${selectedMessage.signature.slice(0, 48)}...`} />
              <DbRow col="aad" val={selectedMessage.aad} />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Encrypted Wire Envelope</span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  selectedMessage.signatureValid
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-red-500/15 text-red-300 border border-red-500/30'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {selectedMessage.signatureValid ? 'ECDSA Valid' : 'Signature Invalid'}
              </span>
            </div>

            <div className="space-y-2.5 font-mono text-[11px]">
              <Field label="Message ID" value={selectedMessage.id} />
              <Field label="AAD (Authenticated Metadata)" value={selectedMessage.aad} />
              <Field label="IV (96-bit Random Nonce)" value={selectedMessage.iv} />
              <Field
                label={`Ciphertext (AES-256-GCM + 128-bit Tag · ${selectedMessage.ciphertext.length} chars)`}
                value={
                  selectedMessage.ciphertext.length > 260
                    ? `${selectedMessage.ciphertext.slice(0, 260)}... [truncated]`
                    : selectedMessage.ciphertext
                }
                highlight
              />
              <Field label="ECDSA P-256 Signature" value={selectedMessage.signature} />
              <Field
                label="Decrypted Content (Browser Only)"
                value={
                  selectedMessage.attachment
                    ? `${selectedMessage.text ? `${selectedMessage.text}\n` : ''}[Encrypted Attachment: ${selectedMessage.attachment.name} · ${selectedMessage.attachment.mimeType}]`
                    : selectedMessage.text ?? '[Decryption Failed]'
                }
                plaintext
              />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function TabBtn({ active, onClick, icon, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`pb-2.5 px-2.5 font-medium border-b-2 inline-flex items-center gap-1.5 transition cursor-pointer ${
        active
          ? 'border-cyan-400 text-cyan-300'
          : 'border-transparent text-slate-400 hover:text-slate-200'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function StepCard({ step, title, desc }) {
  return (
    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-start gap-3">
      <div className="w-6 h-6 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold text-[11px] flex items-center justify-center shrink-0">
        {step}
      </div>
      <div>
        <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          {title}
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
        </div>
        <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{desc}</p>
      </div>
    </div>
  );
}

function DbRow({ col, val, amber }) {
  return (
    <div className="grid grid-cols-3 border-b border-slate-800/70 last:border-b-0">
      <div className="p-2 bg-slate-900/60 text-slate-400 border-r border-slate-800/70 truncate">
        {col}
      </div>
      <div className={`col-span-2 p-2 break-all ${amber ? 'text-amber-300' : 'text-slate-200'}`}>
        {val}
      </div>
    </div>
  );
}

function Field({ label, value, highlight, plaintext }) {
  return (
    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
      <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">{label}</div>
      <div
        className={`break-all whitespace-pre-wrap leading-relaxed ${
          plaintext
            ? 'text-emerald-300 font-sans text-xs'
            : highlight
            ? 'text-amber-300'
            : 'text-slate-300'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
