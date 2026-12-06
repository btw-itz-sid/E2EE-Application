import { useMemo, useState } from 'react';
import {
  Cpu,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

function getPasswordStrength(pw) {
  if (!pw) return { score: 0, label: '', color: 'bg-slate-800' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/[0-9]/.test(pw) || /[^a-zA-Z0-9]/.test(pw)) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-red-500' };
  if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-cyan-500' };
  return { score: 4, label: 'Strong', color: 'bg-emerald-500' };
}

export function AuthScreen() {
  const { login, register, cryptoStatus } = useAuth();
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register({ username: username.trim(), displayName: displayName.trim(), password });
      } else {
        await login({ username: username.trim(), password });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#060913] flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      {/* Ambient background gradients */}
      <div className="pointer-events-none absolute -top-32 -right-24 w-[34rem] h-[34rem] rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -left-24 w-[32rem] h-[32rem] rounded-full bg-cyan-500/10 blur-3xl" />

      <div className="relative w-full max-w-5xl grid lg:grid-cols-12 bg-slate-900/75 border border-slate-800/90 rounded-3xl shadow-[0_24px_80px_rgba(0,0,0,0.65)] overflow-hidden backdrop-blur-xl">
        {/* Left Cryptography Showcase */}
        <div className="lg:col-span-5 bg-gradient-to-b from-slate-900/95 via-slate-900/80 to-slate-950/95 border-b lg:border-b-0 lg:border-r border-slate-800/80 p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-7">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Zero-Knowledge E2EE
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
                <Sparkles className="w-3 h-3 text-cyan-400" />
                Web Crypto API
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
                <Lock className="w-6 h-6 text-slate-950 stroke-[2.4]" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">CipherChat</h1>
                <p className="text-xs text-slate-400">Private Real-Time Messaging</p>
              </div>
            </div>

            <p className="text-sm text-slate-300/90 mt-5 leading-relaxed">
              Full-stack end-to-end encrypted communication where keys are generated, derived, and
              verified strictly inside your browser.
            </p>

            <div className="mt-7 space-y-3">
              <FeatureCard
                icon={<KeyRound className="w-4 h-4 text-emerald-400" />}
                title="ECDH P-256 + HKDF-SHA256"
                desc="Unique per-conversation AES-256-GCM keys derived locally."
              />
              <FeatureCard
                icon={<Lock className="w-4 h-4 text-cyan-400" />}
                title="AES-256-GCM + ECDSA Signatures"
                desc="Authenticated text & file encryption with tamper detection."
              />
              <FeatureCard
                icon={<Fingerprint className="w-4 h-4 text-violet-400" />}
                title="60-Digit Safety Numbers"
                desc="Out-of-band fingerprint verification against MITM attacks."
              />
              <FeatureCard
                icon={<Cpu className="w-4 h-4 text-amber-400" />}
                title="PBKDF2 Key Wrapping (210k)"
                desc="Server stores only your encrypted key bundle—never your password."
              />
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
            <span>Zero-Knowledge Server Architecture</span>
            <span className="font-mono text-emerald-400/80">TLS + E2EE</span>
          </div>
        </div>

        {/* Right Form */}
        <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto">
            <h2 className="text-xl font-bold text-white">
              {mode === 'login' ? 'Welcome back' : 'Create your encrypted identity'}
            </h2>
            <p className="text-xs text-slate-400 mt-1 mb-6">
              {mode === 'login'
                ? 'Your passphrase derives your local Key Encryption Key to unlock your private keys.'
                : 'A fresh ECDH & ECDSA P-256 key pair will be generated in your browser.'}
            </p>

            <div className="flex gap-1.5 p-1 bg-slate-950/90 rounded-2xl border border-slate-800 mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  mode === 'login'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-950/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  mode === 'register'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-950/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Create Account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  pattern="[a-zA-Z0-9_.\-]{3,24}"
                  placeholder="e.g. alice_99"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/90 border border-slate-800 text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    placeholder="e.g. Alice Johnson"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-950/90 border border-slate-800 text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Passphrase
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder="Minimum 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-4 pr-11 py-2.5 rounded-xl bg-slate-950/90 border border-slate-800 text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                    aria-label={showPassword ? 'Hide passphrase' : 'Show passphrase'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {mode === 'register' && password.length > 0 && (
                  <div className="mt-2">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((step) => (
                        <div
                          key={step}
                          className={`h-1 rounded-full transition-colors ${
                            strength.score >= step ? strength.color : 'bg-slate-800'
                          }`}
                        />
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Passphrase strength: <span className="text-slate-200">{strength.label}</span>
                    </p>
                  </div>
                )}
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                  {error}
                </div>
              )}

              {submitting && cryptoStatus && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
                  <span>{cryptoStatus}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-semibold text-sm transition shadow-lg shadow-emerald-950/60 cursor-pointer"
              >
                {submitting
                  ? 'Executing Client Cryptography...'
                  : mode === 'register'
                  ? 'Generate Keys & Register'
                  : 'Unlock Keys & Sign In'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeatureCard({ icon, title, desc }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-950/60 border border-slate-800/70">
      <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 shrink-0">{icon}</div>
      <div>
        <p className="text-xs font-semibold text-slate-200">{title}</p>
        <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{desc}</p>
      </div>
    </div>
  );
}
