'use client';

import Link from 'next/link';
import {
  ArrowRight,
  Database,
  FileLock2,
  Fingerprint,
  FlaskConical,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UsersRound,
} from 'lucide-react';
import { CipherChatLogo } from '@/components/Logo';
import { useAppStore } from '@/stores/useAppStore';

export default function LandingPage() {
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const user = useAppStore((s) => s.user);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-[var(--cc-border)] bg-[var(--cc-bg)]/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <CipherChatLogo size={34} showWordmark />
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/cipherlab"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
            >
              <FlaskConical className="w-3.5 h-3.5 text-emerald-500" />
              CipherLab
            </Link>
            <Link
              href="/about"
              className="hidden sm:inline-flex px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
            >
              Architecture
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-xl cc-card text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {user ? (
              <Link
                href="/chat"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
              >
                Open Chats
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3.5 py-2 rounded-xl cc-card text-xs font-semibold hover:opacity-90 transition"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-16 sm:pt-20 sm:pb-24">
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 text-xs font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Private by design. Secure by default.
              </div>

              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.12]">
                End-to-End Encrypted Messaging Built on{' '}
                <span className="text-emerald-500">Zero-Knowledge</span> Cryptography
              </h1>

              <p className="text-sm sm:text-base text-[var(--cc-text-muted)] leading-relaxed max-w-2xl">
                CipherChat encrypts every direct message, group conversation, reaction, and file
                attachment inside your browser using the Web Crypto API before a single byte touches
                our PostgreSQL database or S3 storage.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={user ? '/chat' : '/register'}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition shadow-lg shadow-emerald-950/30"
                >
                  {user ? 'Go to Messages' : 'Create Encrypted Account'}
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/cipherlab"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl cc-card text-sm font-semibold hover:border-emerald-500/40 transition"
                >
                  <FlaskConical className="w-4 h-4 text-teal-500" />
                  Launch CipherLab Demo
                </Link>
              </div>
            </div>

            {/* Architecture Summary Card */}
            <div className="lg:col-span-5 cc-card rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-[var(--cc-border)] pb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-500">
                  Cryptographic Pipeline
                </span>
                <span className="font-mono text-[11px] text-[var(--cc-text-muted)]">
                  Web Crypto API
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <PipelineRow
                  step="01"
                  title="Device Key Generation"
                  detail="ECDH P-256 + ECDSA P-256 stored in browser IndexedDB (non-extractable)."
                />
                <PipelineRow
                  step="02"
                  title="Key Agreement & Derivation"
                  detail="ECDH shared secret stretched with HKDF-SHA256 using conversation context."
                />
                <PipelineRow
                  step="03"
                  title="Authenticated Encryption"
                  detail="AES-256-GCM with fresh 96-bit CSPRNG nonce + metadata AAD binding."
                />
                <PipelineRow
                  step="04"
                  title="Ciphertext-Only Storage"
                  detail="PostgreSQL & S3 store encrypted envelopes—never plaintext or private keys."
                />
              </div>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section className="border-t border-[var(--cc-border)] bg-[var(--cc-surface)]/50 py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                Complete Security &amp; Messaging Architecture
              </h2>
              <p className="text-xs sm:text-sm text-[var(--cc-text-muted)] mt-2">
                Designed for transparent cryptographic verification, modern real-time usability, and
                rigorous academic evaluation.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <FeatureItem
                icon={<KeyRound className="w-5 h-5 text-emerald-500" />}
                title="Browser-Side Key Custody"
                desc="Private keys are generated locally and persisted as non-extractable CryptoKeys in IndexedDB—never sent to the server."
              />
              <FeatureItem
                icon={<Fingerprint className="w-5 h-5 text-teal-500" />}
                title="60-Digit Safety Numbers"
                desc="Out-of-band SHA-256 key verification detects unauthorized public-key replacement and MITM tampering."
              />
              <FeatureItem
                icon={<UsersRound className="w-5 h-5 text-emerald-500" />}
                title="Epoch-Rotated Group Encryption"
                desc="Group keys rotate automatically on membership changes so removed members cannot decrypt future group messages."
              />
              <FeatureItem
                icon={<FileLock2 className="w-5 h-5 text-teal-500" />}
                title="Client-Encrypted File Sharing"
                desc="Images, PDFs, audio, voice notes, and video files are encrypted client-side with per-file AES-256-GCM keys."
              />
              <FeatureItem
                icon={<Database className="w-5 h-5 text-emerald-500" />}
                title="Zero-Knowledge Admin Panel"
                desc="Administrators monitor system health and abuse reports without ever accessing private messages or keys."
              />
              <FeatureItem
                icon={<Lock className="w-5 h-5 text-teal-500" />}
                title="Interactive CipherLab"
                desc="Step through key exchange, nonce generation, ciphertext storage, and recipient decryption with synthetic keys."
              />
            </div>
          </div>
        </section>

        {/* Honest Educational Disclaimer */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="cc-card rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <h3 className="text-sm font-semibold">
                Architectural Scope &amp; Academic Transparency
              </h3>
              <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                CipherChat implements real browser-side Web Crypto encryption (ECDH P-256,
                HKDF-SHA256, AES-256-GCM, ECDSA P-256). It is an educational capstone system and is
                not equivalent to the audited Signal Double Ratchet protocol; the server still
                observes routing metadata, and losing browser storage without backup makes prior
                messages unrecoverable.
              </p>
            </div>
            <Link
              href="/about"
              className="px-4 py-2 rounded-xl cc-muted text-xs font-semibold shrink-0 hover:opacity-90"
            >
              Read Full Threat Model
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--cc-border)] py-6 text-center text-xs text-[var(--cc-text-muted)]">
        CipherChat — Private by design. Secure by default.
      </footer>
    </div>
  );
}

function PipelineRow({ step, title, detail }: { step: string; title: string; detail: string }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl cc-muted">
      <span className="font-mono text-[11px] font-bold text-emerald-500 mt-0.5">{step}</span>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-[11px] text-[var(--cc-text-muted)] mt-0.5">{detail}</p>
      </div>
    </div>
  );
}

function FeatureItem({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="cc-card rounded-2xl p-5 space-y-2.5">
      <div className="w-10 h-10 rounded-xl cc-muted flex items-center justify-center">{icon}</div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">{desc}</p>
    </div>
  );
}
