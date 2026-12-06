'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Database, FlaskConical, KeyRound, Lock, Play, ShieldCheck } from 'lucide-react';
import { runCipherLabDemo } from '@cipherchat/crypto';
import { CipherChatLogo } from '@/components/Logo';

interface SimulationOutput {
  samplePlaintext: string;
  alicePublicFingerprint: string;
  bobPublicFingerprint: string;
  safetyNumber: string;
  nonceBase64: string;
  aad: string;
  ciphertextBase64: string;
  signatureBase64: string;
  recoveredPlaintext: string;
  signatureValid: boolean;
}

export default function CipherLabPage() {
  const [sampleText, setSampleText] = useState(
    'Capstone Evaluation Secret: Meet at CS Lab 304 at 14:30!'
  );
  const [result, setResult] = useState<SimulationOutput | null>(null);
  const [running, setRunning] = useState(false);

  async function handleRun() {
    setRunning(true);
    try {
      const out = await runCipherLabDemo(sampleText);
      setResult(out);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="min-h-screen max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--cc-border)] pb-5">
        <div className="flex items-center gap-3">
          <Link href="/">
            <CipherChatLogo size={34} showWordmark />
          </Link>
          <span className="px-2.5 py-1 rounded-full bg-teal-500/15 text-teal-400 text-xs font-semibold inline-flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5" />
            CipherLab Interactive Demo
          </span>
        </div>
        <div className="flex gap-2">
          <Link href="/about" className="px-3.5 py-2 rounded-xl cc-card text-xs font-semibold">
            Architecture Docs
          </Link>
          <Link
            href="/chat"
            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
          >
            Open Live Chat
          </Link>
        </div>
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">
          CipherLab — Live End-to-End Encryption Demonstration
        </h1>
        <p className="text-xs sm:text-sm text-[var(--cc-text-muted)] max-w-3xl leading-relaxed">
          Isolated interactive sandbox for capstone presentation. Uses strictly synthetic,
          ephemeral P-256 keys—never real user private keys or production messages.
        </p>
      </div>

      {/* Input Runner */}
      <div className="cc-card rounded-2xl p-5 space-y-4">
        <label className="block text-xs font-semibold">1. Original Sample Message (Sender Device)</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            className="flex-1 px-4 py-2.5 rounded-xl cc-muted border border-[var(--cc-border)] text-sm focus:outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            disabled={running || !sampleText.trim()}
            onClick={handleRun}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <Play className="w-4 h-4" />
            {running ? 'Running Web Crypto...' : 'Run Encryption Pipeline'}
          </button>
        </div>
      </div>

      {/* 8-Stage Interactive Pipeline */}
      {result && (
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <StageCard
            num="Stage 1"
            title="Original Plaintext"
            icon={<Lock className="w-4 h-4 text-emerald-500" />}
            body={result.samplePlaintext}
          />
          <StageCard
            num="Stage 2"
            title="ECDH P-256 Public Exchange"
            icon={<KeyRound className="w-4 h-4 text-teal-500" />}
            mono
            body={`Alice FP: ${result.alicePublicFingerprint}\nBob FP:   ${result.bobPublicFingerprint}`}
          />
          <StageCard
            num="Stage 3"
            title="HKDF-SHA256 & Safety Number"
            icon={<ShieldCheck className="w-4 h-4 text-emerald-500" />}
            mono
            body={`Context: cipherchat-aes256gcm-dm-v1\nSafety #: ${result.safetyNumber.slice(0, 29)}...`}
          />
          <StageCard
            num="Stage 4"
            title="AES-256-GCM + 96-bit Nonce"
            icon={<Lock className="w-4 h-4 text-teal-500" />}
            mono
            body={`Nonce: ${result.nonceBase64}\nAAD: ${result.aad}`}
          />
          <StageCard
            num="Stage 5"
            title="Generated Ciphertext"
            icon={<Lock className="w-4 h-4 text-amber-500" />}
            mono
            highlight
            body={result.ciphertextBase64}
          />
          <StageCard
            num="Stage 6"
            title="PostgreSQL Server Storage"
            icon={<Database className="w-4 h-4 text-amber-500" />}
            mono
            body={`{\n  "ciphertext": "${result.ciphertextBase64.slice(0, 22)}...",\n  "nonce": "${result.nonceBase64}",\n  "plaintext": null // NEVER STORED\n}`}
          />
          <StageCard
            num="Stage 7"
            title="Recipient ECDSA Verify & Decrypt"
            icon={<ShieldCheck className="w-4 h-4 text-emerald-500" />}
            body={`ECDSA P-256 Signature: ${result.signatureValid ? 'Valid ✓' : 'Failed ✗'}\nAES-GCM Tag Verified ✓`}
          />
          <StageCard
            num="Stage 8"
            title="Recovered Plaintext"
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-500" />}
            body={result.recoveredPlaintext}
          />
        </div>
      )}

      {/* Educational Explainers & Architecture Flow */}
      <div className="cc-card rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold">Cryptographic Concepts Explained</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono cc-muted p-4 rounded-xl">
          <span>Sender Plaintext</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-500" />
          <span>ECDH + HKDF-SHA256</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-500" />
          <span>AES-256-GCM(Nonce, AAD)</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-500" />
          <span>ECDSA Sign</span>
          <ArrowRight className="w-3.5 h-3.5 text-amber-500" />
          <span>Blind Server (PostgreSQL)</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-500" />
          <span>Recipient Decrypt</span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <Concept
            title="ECDH (P-256)"
            desc="Elliptic Curve Diffie-Hellman lets Alice and Bob compute an identical shared secret over an untrusted server without ever transmitting private keys."
          />
          <Concept
            title="HKDF-SHA256"
            desc="Extracts uniform entropy from the ECDH secret and binds it to the conversation ID using context separation labels."
          />
          <Concept
            title="AES-256-GCM (AEAD)"
            desc="Provides both confidentiality and integrity. Any modification to ciphertext, nonce, or AAD metadata causes decryption to fail immediately."
          />
          <Concept
            title="ECDSA Signatures"
            desc="Authenticates the sender's device identity key over (AAD | Nonce | Ciphertext), defending against ciphertext forgery."
          />
        </div>
      </div>
    </div>
  );
}

function StageCard({
  num,
  title,
  icon,
  body,
  mono,
  highlight,
}: {
  num: string;
  title: string;
  icon: React.ReactNode;
  body: string;
  mono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="cc-card rounded-2xl p-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">
          {num}
        </span>
        {icon}
      </div>
      <p className="font-semibold text-xs">{title}</p>
      <pre
        className={`text-[11px] whitespace-pre-wrap break-all leading-relaxed ${
          mono ? 'font-mono' : 'font-sans'
        } ${highlight ? 'text-amber-400' : 'text-[var(--cc-text-muted)]'}`}
      >
        {body}
      </pre>
    </div>
  );
}

function Concept({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="p-4 rounded-xl cc-muted space-y-1.5">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-[var(--cc-text-muted)] leading-relaxed">{desc}</p>
    </div>
  );
}
