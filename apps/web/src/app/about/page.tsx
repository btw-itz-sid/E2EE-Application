'use client';

import Link from 'next/link';
import { BookOpen, FlaskConical, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { CipherChatLogo } from '@/components/Logo';
import { CryptoWarningBanner } from '@/components/CryptoWarningBanner';

export default function AboutPage() {
  return (
    <div className="min-h-screen max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex items-center justify-between border-b border-[var(--cc-border)] pb-5">
        <Link href="/">
          <CipherChatLogo size={34} showWordmark />
        </Link>
        <div className="flex gap-2">
          <Link href="/cipherlab" className="px-3.5 py-2 rounded-xl cc-card text-xs font-semibold">
            CipherLab
          </Link>
          <Link
            href="/chat"
            className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
          >
            Open App
          </Link>
        </div>
      </div>

      <div className="space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-500">
          <BookOpen className="w-4 h-4" />
          Computer Science Capstone Project
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          About CipherChat &amp; Security Architecture
        </h1>
        <p className="text-sm text-[var(--cc-text-muted)] leading-relaxed">
          CipherChat is a full-stack End-to-End Encrypted messaging platform demonstrating practical
          applied cryptography with Next.js App Router, Express, Socket.IO, PostgreSQL/Prisma,
          Redis, and S3-compatible object storage.
        </p>
      </div>

      <CryptoWarningBanner />

      <div className="grid sm:grid-cols-2 gap-4 text-xs">
        <div className="cc-card rounded-2xl p-5 space-y-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-500" />
            Implemented Cryptographic Stack
          </h2>
          <ul className="space-y-1.5 text-[var(--cc-text-muted)] list-disc list-inside">
            <li>Key Agreement: ECDH P-256 (Web Crypto API)</li>
            <li>Key Derivation: HKDF-SHA256 with conversation context separation</li>
            <li>Symmetric AEAD: AES-256-GCM with fresh 96-bit nonces + AAD</li>
            <li>Signatures: ECDSA P-256 over envelope metadata and ciphertext</li>
            <li>Password Hashing: Argon2id with optional TOTP 2FA</li>
          </ul>
        </div>

        <div className="cc-card rounded-2xl p-5 space-y-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-500" />
            Honest Security Limitations
          </h2>
          <ul className="space-y-1.5 text-[var(--cc-text-muted)] list-disc list-inside">
            <li>Not equivalent to the audited Signal Double Ratchet protocol</li>
            <li>Static device identity keys do not provide per-message forward secrecy</li>
            <li>Server observes routing metadata (user IDs, timestamps, group sizes)</li>
            <li>Remote message deletion cannot erase copies already retained by recipients</li>
            <li>Server cannot scan encrypted attachments for malware</li>
          </ul>
        </div>
      </div>

      <div className="cc-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-500" />
          <span className="text-xs text-[var(--cc-text-muted)]">
            Explore the interactive encryption pipeline with synthetic demo keys in CipherLab.
          </span>
        </div>
        <Link
          href="/cipherlab"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
        >
          <FlaskConical className="w-3.5 h-3.5" />
          Open CipherLab
        </Link>
      </div>
    </div>
  );
}
