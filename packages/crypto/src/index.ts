/**
 * @cipherchat/crypto — Client-Side Web Crypto API Engine
 *
 * SECURITY BOUNDARY:
 * - Intended exclusively for client-side execution (browsers / client tests).
 * - Uses native Web Crypto API (ECDH P-256, ECDSA P-256, HKDF-SHA256, AES-256-GCM).
 * - Never logs private keys, shared secrets, or decrypted plaintexts.
 * - Educational E2EE architecture: NOT equivalent to audited Signal Double Ratchet.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface PublicEcJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export interface DeviceKeyMaterial {
  ecdhPublicJwk: PublicEcJwk;
  ecdsaPublicJwk: PublicEcJwk;
  ecdhPrivateKey: CryptoKey;
  ecdsaPrivateKey: CryptoKey;
  fingerprint: string;
}

export interface EncryptedEnvelope {
  ciphertext: string;
  nonce: string;
  aad: string;
  signature: string;
  encryptionVersion: 'AES-256-GCM-v1';
}

export interface SafetyNumberResult {
  digits: string;
  blocks: string[];
  shortHex: string;
}

// Guard against accidental execution inside Node backend request handlers
export function assertClientCryptoRuntime(): void {
  if (typeof globalThis.crypto?.subtle === 'undefined') {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment');
  }
  if (
    typeof process !== 'undefined' &&
    process.env?.CIPHERCHAT_SERVER_RUNTIME === 'true' &&
    process.env?.NODE_ENV !== 'test'
  ) {
    throw new Error('SECURITY VIOLATION: @cipherchat/crypto cannot execute on the backend server');
  }
}

export function utf8Encode(input: string): Uint8Array {
  return textEncoder.encode(input);
}

export function utf8Decode(bytes: ArrayBuffer | Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function toBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function stripPublicJwk(jwk: JsonWebKey): PublicEcJwk {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new Error('Expected EC P-256 JWK');
  }
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
}

// Track generated nonces per session to guarantee zero accidental reuse
const usedNonces = new Set<string>();

export function generateUniqueNonceBase64(): string {
  assertClientCryptoRuntime();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const b64 = bytesToBase64(bytes);
    if (!usedNonces.has(b64)) {
      if (usedNonces.size > 50_000) usedNonces.clear();
      usedNonces.add(b64);
      return b64;
    }
  }
  throw new Error('CSPRNG nonce uniqueness check failed');
}

export async function computePublicKeyFingerprint(
  ecdhPublicJwk: PublicEcJwk,
  ecdsaPublicJwk: PublicEcJwk
): Promise<string> {
  assertClientCryptoRuntime();
  const canonical = JSON.stringify({
    ecdh: stripPublicJwk(ecdhPublicJwk),
    ecdsa: stripPublicJwk(ecdsaPublicJwk),
  });
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toBufferSource(utf8Encode(canonical)));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

/**
 * Generates device-specific ECDH (key agreement) and ECDSA (signature) P-256 keys.
 * Runtime handles are re-imported as non-extractable CryptoKeys for IndexedDB persistence.
 */
export async function generateDeviceKeys(): Promise<DeviceKeyMaterial> {
  assertClientCryptoRuntime();
  const [ecdhPair, ecdsaPair] = await Promise.all([
    globalThis.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ]),
  ]);

  const [ecdhPubRaw, ecdhPrivJwk, ecdsaPubRaw, ecdsaPrivJwk] = await Promise.all([
    globalThis.crypto.subtle.exportKey('jwk', ecdhPair.publicKey),
    globalThis.crypto.subtle.exportKey('jwk', ecdhPair.privateKey),
    globalThis.crypto.subtle.exportKey('jwk', ecdsaPair.publicKey),
    globalThis.crypto.subtle.exportKey('jwk', ecdsaPair.privateKey),
  ]);

  // Re-import as non-extractable runtime CryptoKeys so private material cannot be exported again
  const [ecdhPrivateKey, ecdsaPrivateKey] = await Promise.all([
    globalThis.crypto.subtle.importKey(
      'jwk',
      ecdhPrivJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    ),
    globalThis.crypto.subtle.importKey(
      'jwk',
      ecdsaPrivJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    ),
  ]);

  const ecdhPublicJwk = stripPublicJwk(ecdhPubRaw);
  const ecdsaPublicJwk = stripPublicJwk(ecdsaPubRaw);
  const fingerprint = await computePublicKeyFingerprint(ecdhPublicJwk, ecdsaPublicJwk);

  return {
    ecdhPublicJwk,
    ecdsaPublicJwk,
    ecdhPrivateKey,
    ecdsaPrivateKey,
    fingerprint,
  };
}

/**
 * Derives a conversation-bound AES-256-GCM key via ECDH P-256 + HKDF-SHA256.
 */
export async function derivePairwiseConversationKey(params: {
  myEcdhPrivateKey: CryptoKey;
  peerEcdhPublicJwk: PublicEcJwk;
  conversationId: string;
  contextLabel?: string;
}): Promise<CryptoKey> {
  assertClientCryptoRuntime();
  const peerPub = await globalThis.crypto.subtle.importKey(
    'jwk',
    stripPublicJwk(params.peerEcdhPublicJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await globalThis.crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPub },
    params.myEcdhPrivateKey,
    256
  );

  const hkdfKey = await globalThis.crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, [
    'deriveKey',
  ]);

  const salt = await globalThis.crypto.subtle.digest(
    'SHA-256',
    toBufferSource(utf8Encode(`cipherchat-conv:${params.conversationId}`))
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: toBufferSource(utf8Encode(params.contextLabel || 'cipherchat-aes256gcm-dm-v1')),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts plaintext with AES-256-GCM + AAD and signs with ECDSA P-256.
 */
export async function encryptAndSignPayload(params: {
  plaintext: string;
  aesKey: CryptoKey;
  ecdsaPrivateKey: CryptoKey;
  aad: string;
}): Promise<EncryptedEnvelope> {
  assertClientCryptoRuntime();
  const nonce = generateUniqueNonceBase64();
  const nonceBytes = base64ToBytes(nonce);

  const ciphertextBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toBufferSource(nonceBytes),
      additionalData: toBufferSource(utf8Encode(params.aad)),
      tagLength: 128,
    },
    params.aesKey,
    toBufferSource(utf8Encode(params.plaintext))
  );

  const ciphertext = bytesToBase64(ciphertextBuf);
  const sigInput = `${params.aad}|${nonce}|${ciphertext}`;

  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    params.ecdsaPrivateKey,
    toBufferSource(utf8Encode(sigInput))
  );

  return {
    ciphertext,
    nonce,
    aad: params.aad,
    signature: bytesToBase64(sigBuf),
    encryptionVersion: 'AES-256-GCM-v1',
  };
}

/**
 * Verifies ECDSA signature (if provided), validates AAD, and decrypts AES-256-GCM ciphertext.
 */
export async function verifyAndDecryptPayload(params: {
  ciphertext: string;
  nonce: string;
  aad: string;
  expectedAadPrefix?: string;
  signature?: string | null;
  senderEcdsaPublicJwk?: PublicEcJwk | null;
  aesKey: CryptoKey;
}): Promise<{ plaintext: string | null; signatureValid: boolean; error: string | null }> {
  assertClientCryptoRuntime();

  if (params.expectedAadPrefix && !params.aad.startsWith(params.expectedAadPrefix)) {
    return { plaintext: null, signatureValid: false, error: 'Metadata AAD binding mismatch' };
  }

  let signatureValid = true;
  if (params.signature && params.senderEcdsaPublicJwk) {
    try {
      const pubKey = await globalThis.crypto.subtle.importKey(
        'jwk',
        stripPublicJwk(params.senderEcdsaPublicJwk),
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      const sigInput = `${params.aad}|${params.nonce}|${params.ciphertext}`;
      signatureValid = await globalThis.crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        pubKey,
        toBufferSource(base64ToBytes(params.signature)),
        toBufferSource(utf8Encode(sigInput))
      );
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      return { plaintext: null, signatureValid: false, error: 'ECDSA signature verification failed' };
    }
  }

  try {
    const decryptedBuf = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toBufferSource(base64ToBytes(params.nonce)),
        additionalData: toBufferSource(utf8Encode(params.aad)),
        tagLength: 128,
      },
      params.aesKey,
      toBufferSource(base64ToBytes(params.ciphertext))
    );
    return {
      plaintext: utf8Decode(decryptedBuf),
      signatureValid,
      error: null,
    };
  } catch {
    return {
      plaintext: null,
      signatureValid,
      error: 'AES-256-GCM decryption failed (incorrect key or modified ciphertext)',
    };
  }
}

/**
 * Group Encryption Helpers (Sender/Epoch Group Key distributed via pairwise ECDH envelopes)
 */
export async function generateGroupEpochKey(): Promise<{
  groupKey: CryptoKey;
  rawGroupKeyBase64: string;
}> {
  assertClientCryptoRuntime();
  const groupKey = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const raw = await globalThis.crypto.subtle.exportKey('raw', groupKey);
  return {
    groupKey,
    rawGroupKeyBase64: bytesToBase64(raw),
  };
}

export async function importGroupEpochKey(rawGroupKeyBase64: string): Promise<CryptoKey> {
  assertClientCryptoRuntime();
  return globalThis.crypto.subtle.importKey(
    'raw',
    toBufferSource(base64ToBytes(rawGroupKeyBase64)),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function wrapGroupKeyForPeer(params: {
  rawGroupKeyBase64: string;
  myEcdhPrivateKey: CryptoKey;
  peerEcdhPublicJwk: PublicEcJwk;
  conversationId: string;
  epoch: number;
  recipientUserId: string;
}): Promise<{ wrappedKeyCiphertext: string; nonce: string; aad: string }> {
  const wrappingKey = await derivePairwiseConversationKey({
    myEcdhPrivateKey: params.myEcdhPrivateKey,
    peerEcdhPublicJwk: params.peerEcdhPublicJwk,
    conversationId: params.conversationId,
    contextLabel: 'cipherchat-group-key-wrap-v1',
  });
  const nonce = generateUniqueNonceBase64();
  const aad = `group-wrap|${params.conversationId}|${params.epoch}|${params.recipientUserId}`;
  const ct = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toBufferSource(base64ToBytes(nonce)),
      additionalData: toBufferSource(utf8Encode(aad)),
      tagLength: 128,
    },
    wrappingKey,
    toBufferSource(base64ToBytes(params.rawGroupKeyBase64))
  );

  return {
    wrappedKeyCiphertext: bytesToBase64(ct),
    nonce,
    aad,
  };
}

export async function unwrapGroupKeyFromPeer(params: {
  wrappedKeyCiphertext: string;
  nonce: string;
  aad: string;
  myEcdhPrivateKey: CryptoKey;
  senderEcdhPublicJwk: PublicEcJwk;
  conversationId: string;
}): Promise<CryptoKey> {
  const wrappingKey = await derivePairwiseConversationKey({
    myEcdhPrivateKey: params.myEcdhPrivateKey,
    peerEcdhPublicJwk: params.senderEcdhPublicJwk,
    conversationId: params.conversationId,
    contextLabel: 'cipherchat-group-key-wrap-v1',
  });

  const rawKey = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toBufferSource(base64ToBytes(params.nonce)),
      additionalData: toBufferSource(utf8Encode(params.aad)),
      tagLength: 128,
    },
    wrappingKey,
    toBufferSource(base64ToBytes(params.wrappedKeyCiphertext))
  );

  return globalThis.crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Client-side File Encryption (per-file AES-256-GCM key; key travels only inside encrypted message)
 */
export async function encryptFileForUpload(fileBytes: Uint8Array): Promise<{
  encryptedBytes: Uint8Array;
  fileKeyBase64: string;
  fileNonceBase64: string;
  sha256Ciphertext: string;
}> {
  assertClientCryptoRuntime();
  const fileKey = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const rawKey = await globalThis.crypto.subtle.exportKey('raw', fileKey);
  const fileNonceBase64 = generateUniqueNonceBase64();
  const nonceBytes = base64ToBytes(fileNonceBase64);

  const encryptedBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toBufferSource(nonceBytes),
      tagLength: 128,
    },
    fileKey,
    toBufferSource(fileBytes)
  );

  const encryptedBytes = new Uint8Array(encryptedBuf);
  const digestBuf = await globalThis.crypto.subtle.digest('SHA-256', toBufferSource(encryptedBytes));
  const sha256Ciphertext = Array.from(new Uint8Array(digestBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    encryptedBytes,
    fileKeyBase64: bytesToBase64(rawKey),
    fileNonceBase64,
    sha256Ciphertext,
  };
}

export async function decryptDownloadedFile(params: {
  encryptedBytes: Uint8Array;
  fileKeyBase64: string;
  fileNonceBase64: string;
}): Promise<Uint8Array> {
  assertClientCryptoRuntime();
  const fileKey = await globalThis.crypto.subtle.importKey(
    'raw',
    toBufferSource(base64ToBytes(params.fileKeyBase64)),
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const decrypted = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toBufferSource(base64ToBytes(params.fileNonceBase64)),
      tagLength: 128,
    },
    fileKey,
    toBufferSource(params.encryptedBytes)
  );
  return new Uint8Array(decrypted);
}

/**
 * Deterministic 60-digit Safety Number for out-of-band MITM verification.
 */
export async function computeSafetyNumber(
  userA: { id: string; ecdhPublicJwk: PublicEcJwk; ecdsaPublicJwk: PublicEcJwk },
  userB: { id: string; ecdhPublicJwk: PublicEcJwk; ecdsaPublicJwk: PublicEcJwk }
): Promise<SafetyNumberResult> {
  assertClientCryptoRuntime();
  const sorted = [userA, userB].sort((a, b) => a.id.localeCompare(b.id));
  const canonical = JSON.stringify(
    sorted.map((u) => ({
      id: u.id,
      ecdh: stripPublicJwk(u.ecdhPublicJwk),
      ecdsa: stripPublicJwk(u.ecdsaPublicJwk),
    }))
  );

  let hash = new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', toBufferSource(utf8Encode(canonical)))
  );
  for (let i = 0; i < 512; i += 1) {
    const combined = new Uint8Array(hash.length + canonical.length);
    combined.set(hash, 0);
    combined.set(utf8Encode(canonical), hash.length);
    hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', toBufferSource(combined)));
  }

  const secondHash = new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', toBufferSource(hash))
  );
  const pool = new Uint8Array(64);
  pool.set(hash, 0);
  pool.set(secondHash, 32);

  const blocks: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const offset = i * 5;
    const val =
      (pool[offset]! * 2 ** 32 +
        pool[offset + 1]! * 2 ** 24 +
        pool[offset + 2]! * 2 ** 16 +
        pool[offset + 3]! * 2 ** 8 +
        pool[offset + 4]!) %
      100000;
    blocks.push(String(val).padStart(5, '0'));
  }

  const shortHex = Array.from(hash.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');

  return { digits: blocks.join(' '), blocks, shortHex };
}

/**
 * Replay & duplicate detection tracker for incoming clientMessageIds.
 */
export class ReplayGuard {
  private seen = new Set<string>();

  register(senderId: string, clientMessageId: string): boolean {
    const key = `${senderId}:${clientMessageId}`;
    if (this.seen.has(key)) {
      return false;
    }
    if (this.seen.size > 100_000) this.seen.clear();
    this.seen.add(key);
    return true;
  }
}

/**
 * Synthetic CipherLab Demonstration Runner (uses strictly ephemeral synthetic keys).
 */
export async function runCipherLabDemo(samplePlaintext: string): Promise<{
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
}> {
  const [alice, bob] = await Promise.all([generateDeviceKeys(), generateDeviceKeys()]);
  const syntheticConvId = 'cipherlab-synthetic-session';
  const [aliceKey, bobKey] = await Promise.all([
    derivePairwiseConversationKey({
      myEcdhPrivateKey: alice.ecdhPrivateKey,
      peerEcdhPublicJwk: bob.ecdhPublicJwk,
      conversationId: syntheticConvId,
    }),
    derivePairwiseConversationKey({
      myEcdhPrivateKey: bob.ecdhPrivateKey,
      peerEcdhPublicJwk: alice.ecdhPublicJwk,
      conversationId: syntheticConvId,
    }),
  ]);

  const aad = `${syntheticConvId}|synthetic-alice|demo-msg-1|AES-256-GCM-v1`;
  const envelope = await encryptAndSignPayload({
    plaintext: samplePlaintext,
    aesKey: aliceKey,
    ecdsaPrivateKey: alice.ecdsaPrivateKey,
    aad,
  });

  const decrypted = await verifyAndDecryptPayload({
    ciphertext: envelope.ciphertext,
    nonce: envelope.nonce,
    aad: envelope.aad,
    signature: envelope.signature,
    senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
    aesKey: bobKey,
  });

  const safety = await computeSafetyNumber(
    { id: 'synthetic-alice', ecdhPublicJwk: alice.ecdhPublicJwk, ecdsaPublicJwk: alice.ecdsaPublicJwk },
    { id: 'synthetic-bob', ecdhPublicJwk: bob.ecdhPublicJwk, ecdsaPublicJwk: bob.ecdsaPublicJwk }
  );

  return {
    samplePlaintext,
    alicePublicFingerprint: alice.fingerprint,
    bobPublicFingerprint: bob.fingerprint,
    safetyNumber: safety.digits,
    nonceBase64: envelope.nonce,
    aad: envelope.aad,
    ciphertextBase64: envelope.ciphertext,
    signatureBase64: envelope.signature,
    recoveredPlaintext: decrypted.plaintext ?? '',
    signatureValid: decrypted.signatureValid,
  };
}
