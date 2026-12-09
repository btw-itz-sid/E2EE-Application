import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicPort = Number(process.env.PORT || 3000);
if (!Number.isInteger(publicPort) || publicPort < 1 || publicPort > 65535 || publicPort === 4000) {
  throw new Error('PORT must be a valid public port different from the internal backend port 4000.');
}
for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
  if ((process.env[name] || '').length < 32) {
    throw new Error(`${name} must be configured as a random secret of at least 32 characters.`);
  }
}
const configuredTotpKey = process.env.TOTP_ENCRYPTION_KEY || '';
// Render generates 256-bit secrets as base64; the app config expects hex.
const totpKey = /^[A-Za-z0-9+/]{43}=$/.test(configuredTotpKey)
  ? Buffer.from(configuredTotpKey, 'base64').toString('hex') : configuredTotpKey;
if (!/^[a-f0-9]{64}$/i.test(totpKey)) {
  throw new Error('TOTP_ENCRYPTION_KEY must encode 32 random bytes as hex or base64.');
}

const publicOrigin = process.env.CLIENT_ORIGIN || process.env.RENDER_EXTERNAL_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
if (!publicOrigin || new URL(publicOrigin).protocol !== 'https:') {
  throw new Error('Set CLIENT_ORIGIN to the HTTPS public app URL.');
}
if (process.env.USE_EMBEDDED_PG === 'true' && !process.env.EMBEDDED_PG_DIR) {
  throw new Error('Embedded mode needs EMBEDDED_PG_DIR on a persistent volume.');
}

const env = { ...process.env, NODE_ENV: 'production', CLIENT_ORIGIN: publicOrigin, TOTP_ENCRYPTION_KEY: totpKey };
const children = [];
let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  const timeout = setTimeout(() => {
    for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
    process.exit(code);
  }, 10000);
  Promise.all(children.map((child) => child.exitCode !== null ? Promise.resolve() :
    new Promise((resolve) => child.once('exit', resolve)))).then(() => {
    clearTimeout(timeout);
    process.exit(code);
  });
}
function run(name, args, childEnv = env) {
  const child = spawn(process.execPath, args, { cwd: root, env: childEnv, stdio: 'inherit', windowsHide: true });
  children.push(child);
  child.on('error', (error) => {
    console.error(`${name} failed: ${error.message}`);
    shutdown(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`${name} exited (${signal || code}).`);
      shutdown(code || 1);
    }
  });
  return child;
}
process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));

try {
  if (env.USE_EMBEDDED_PG !== 'true') {
    if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required for cloud PostgreSQL.');
    const migration = run('Database migration', [
      'node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema=prisma/schema.prisma',
    ]);
    // A successful one-off migration is expected to exit before the servers start.
    migration.removeAllListeners('exit');
    const migrationCode = await new Promise((resolve) => migration.once('exit', resolve));
    if (migrationCode !== 0) throw new Error(`Database migration failed (${migrationCode}).`);
  }
  run('Backend', ['apps/server/dist/index.js'], { ...env, PORT: '4000' });
  let healthy = false;
  for (let attempt = 0; attempt < 90 && !stopping; attempt++) {
    try {
      const response = await fetch('http://127.0.0.1:4000/api/health', { signal: AbortSignal.timeout(2000) });
      if (response.ok && (await response.json()).status === 'ok') { healthy = true; break; }
    } catch { /* Wait for the database and server to become ready. */ }
    await delay(1000);
  }
  if (!healthy) throw new Error('Backend did not become healthy within 90 seconds.');
  if (!stopping) run('Frontend', [
    'node_modules/next/dist/bin/next', 'start', 'apps/web', '-p', String(publicPort), '-H', '0.0.0.0',
  ]);
} catch (error) {
  console.error(error.message);
  shutdown(1);
}
