/**
 * Pure Web Crypto API End-to-End Encryption Engine
 *
 * Protocols:
 *  - Password KDF: PBKDF2-SHA256 (210,000 iterations) -> HKDF-SHA256 domain separation
 *      1) authSecret (sent to server for authentication; server never sees raw password)
 *      2) KEK (AES-256-GCM key kept strictly client-side to wrap/unwrap private keys)
 *  - Identity / Signing: ECDSA P-256 (SHA-256)
 *  - Key Exchange: ECDH P-256 + HKDF-SHA256 -> per-conversation AES-256-GCM key
 *  - Message Encryption: AES-256-GCM with fresh 96-bit IV + AAD + ECDSA signature
 *  - MITM Verification: Deterministic 60-digit Signal-style Safety Numbers
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function utf8Encode(str) {
  return textEncoder.encode(str);
}

export function utf8Decode(bytes) {
  return textDecoder.decode(bytes);
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomSaltBase64(byteLength = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToBase64(bytes);
}

/**
 * Derives an authentication secret (for server login) and a local Key Encryption Key (KEK)
 * from the user's password and salt, using domain-separated HKDF-SHA256.
 */
export async function deriveAuthAndKek(password, keySaltBase64) {
  const passwordKey = await crypto.subtle.importKey(
    'raw',
    utf8Encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const masterBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(keySaltBase64),
      iterations: 210000,
      hash: 'SHA-256',
    },
    passwordKey,
    256
  );

  const hkdfMaster = await crypto.subtle.importKey(
    'raw',
    masterBits,
    'HKDF',
    false,
    ['deriveBits', 'deriveKey']
  );

  const zeroSalt = new Uint8Array(32);

  const authBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: zeroSalt,
      info: utf8Encode('e2ee-chat-auth-v1'),
    },
    hkdfMaster,
    256
  );

  const kek = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: zeroSalt,
      info: utf8Encode('e2ee-chat-kek-v1'),
    },
    hkdfMaster,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    authSecret: bytesToBase64(new Uint8Array(authBits)),
    kek,
  };
}

/**
 * Generates ECDH (key agreement) and ECDSA (signature) P-256 key pairs.
 */
export async function generateIdentityKeyPairs() {
  const [ecdhPair, ecdsaPair] = await Promise.all([
    crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']),
  ]);

  const [ecdhPublicJwk, ecdhPrivateJwk, ecdsaPublicJwk, ecdsaPrivateJwk] = await Promise.all([
    crypto.subtle.exportKey('jwk', ecdhPair.publicKey),
    crypto.subtle.exportKey('jwk', ecdhPair.privateKey),
    crypto.subtle.exportKey('jwk', ecdsaPair.publicKey),
    crypto.subtle.exportKey('jwk', ecdsaPair.privateKey),
  ]);

  // Re-import runtime private keys as non-extractable for safer IndexedDB persistence
  const runtimeKeys = await importRuntimePrivateKeys({ ecdhPrivateJwk, ecdsaPrivateJwk });

  return {
    ecdhPublicJwk,
    ecdhPrivateJwk,
    ecdsaPublicJwk,
    ecdsaPrivateJwk,
    ...runtimeKeys,
  };
}

/**
 * Imports private JWKs into non-extractable Web Crypto CryptoKey handles.
 */
export async function importRuntimePrivateKeys({ ecdhPrivateJwk, ecdsaPrivateJwk }) {
  const [ecdhPrivateKey, ecdsaPrivateKey] = await Promise.all([
    crypto.subtle.importKey(
      'jwk',
      ecdhPrivateJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    ),
    crypto.subtle.importKey(
      'jwk',
      ecdsaPrivateJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    ),
  ]);
  return { ecdhPrivateKey, ecdsaPrivateKey };
}

/**
 * Encrypts the user's private keys locally with the KEK before storing the backup blob on the server.
 */
export async function encryptKeyBundle({ ecdhPrivateJwk, ecdsaPrivateJwk }, kek) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = utf8Encode(JSON.stringify({ ecdhPrivateJwk, ecdsaPrivateJwk }));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, payload);

  return {
    bundleIv: bytesToBase64(iv),
    encryptedKeyBundle: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

/**
 * Decrypts the user's encrypted private key bundle using their local KEK.
 */
export async function decryptKeyBundle(encryptedKeyBundle, bundleIv, kek) {
  const plaintextBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(bundleIv) },
    kek,
    base64ToBytes(encryptedKeyBundle)
  );
  const parsed = JSON.parse(utf8Decode(plaintextBuf));
  return importRuntimePrivateKeys(parsed);
}

/**
 * Computes a short hex fingerprint of a user's public identity keys (matches server calculation).
 */
export async function computeKeyFingerprint(ecdhPublicJwk, ecdsaPublicJwk) {
  const canonical = JSON.stringify({
    ecdh: { kty: ecdhPublicJwk.kty, crv: ecdhPublicJwk.crv, x: ecdhPublicJwk.x, y: ecdhPublicJwk.y },
    ecdsa: { kty: ecdsaPublicJwk.kty, crv: ecdsaPublicJwk.crv, x: ecdsaPublicJwk.x, y: ecdsaPublicJwk.y },
  });
  const digest = await crypto.subtle.digest('SHA-256', utf8Encode(canonical));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

/**
 * Derives a shared 256-bit AES-GCM conversation key between two peers using ECDH + HKDF-SHA256.
 */
export async function deriveConversationKey(myEcdhPrivateKey, peerEcdhPublicJwk, myUserId, peerUserId) {
  const peerPublicKey = await crypto.subtle.importKey(
    'jwk',
    peerEcdhPublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    myEcdhPrivateKey,
    256
  );

  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const sortedPair = [myUserId, peerUserId].sort().join(':');
  const salt = await crypto.subtle.digest('SHA-256', utf8Encode(sortedPair));

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: utf8Encode('e2ee-chat-msg-key-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a plaintext message with AES-256-GCM + AAD and signs the ciphertext with ECDSA P-256.
 */
export async function encryptAndSignMessage({
  plaintext,
  senderId,
  recipientId,
  senderKeyFingerprint,
  conversationAesKey,
  myEcdsaPrivateKey,
}) {
  const id = crypto.randomUUID();
  const timestamp = Date.now();
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const aad = `${id}|${senderId}|${recipientId}|${timestamp}`;

  const ciphertextBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: utf8Encode(aad),
      tagLength: 128,
    },
    conversationAesKey,
    utf8Encode(plaintext)
  );

  const iv = bytesToBase64(ivBytes);
  const ciphertext = bytesToBase64(new Uint8Array(ciphertextBuf));
  const sigPayload = `${aad}|${iv}|${ciphertext}`;

  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    myEcdsaPrivateKey,
    utf8Encode(sigPayload)
  );

  return {
    id,
    senderId,
    recipientId,
    ciphertext,
    iv,
    signature: bytesToBase64(new Uint8Array(sigBuf)),
    aad,
    senderKeyFingerprint,
    timestamp,
  };
}

/**
 * Verifies the ECDSA signature and decrypts an AES-256-GCM message.
 */
export async function verifyAndDecryptMessage({
  message,
  conversationAesKey,
  senderEcdsaPublicJwk,
}) {
  const expectedAad = `${message.id}|${message.senderId}|${message.recipientId}|${message.timestamp}`;
  if (message.aad !== expectedAad) {
    return {
      plaintext: null,
      signatureValid: false,
      error: 'Metadata AAD mismatch — potential message tampering',
    };
  }

  let signatureValid = false;
  try {
    const senderEcdsaPubKey = await crypto.subtle.importKey(
      'jwk',
      senderEcdsaPublicJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigPayload = `${message.aad}|${message.iv}|${message.ciphertext}`;
    signatureValid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      senderEcdsaPubKey,
      base64ToBytes(message.signature),
      utf8Encode(sigPayload)
    );
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return {
      plaintext: null,
      signatureValid: false,
      error: 'ECDSA signature verification failed',
    };
  }

  try {
    const plaintextBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(message.iv),
        additionalData: utf8Encode(message.aad),
        tagLength: 128,
      },
      conversationAesKey,
      base64ToBytes(message.ciphertext)
    );
    return {
      plaintext: utf8Decode(plaintextBuf),
      signatureValid: true,
      error: null,
    };
  } catch {
    return {
      plaintext: null,
      signatureValid: true,
      error: 'AES-GCM decryption failed (key mismatch or corrupted ciphertext)',
    };
  }
}

/**
 * Computes a deterministic 60-digit Signal-style Safety Number for two users.
 * Both parties obtain the exact same 12x5-digit code to detect MITM attacks.
 */
export async function computeSafetyNumber(userA, userB) {
  const sorted = [userA, userB].sort((a, b) => a.id.localeCompare(b.id));
  const canonical = JSON.stringify(
    sorted.map((u) => ({
      id: u.id,
      ecdh: { x: u.ecdhPublicJwk.x, y: u.ecdhPublicJwk.y },
      ecdsa: { x: u.ecdsaPublicJwk.x, y: u.ecdsaPublicJwk.y },
    }))
  );

  let hash = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8Encode(canonical)));
  for (let i = 0; i < 512; i += 1) {
    const combined = new Uint8Array(hash.length + canonical.length);
    combined.set(hash, 0);
    combined.set(utf8Encode(canonical), hash.length);
    hash = new Uint8Array(await crypto.subtle.digest('SHA-256', combined));
  }

  // Produce 12 groups of 5 digits using two hashes
  const secondHash = new Uint8Array(await crypto.subtle.digest('SHA-256', hash));
  const pool = new Uint8Array(64);
  pool.set(hash, 0);
  pool.set(secondHash, 32);

  const blocks = [];
  for (let i = 0; i < 12; i += 1) {
    const offset = i * 5;
    const value =
      (pool[offset] * 2 ** 32 +
        pool[offset + 1] * 2 ** 24 +
        pool[offset + 2] * 2 ** 16 +
        pool[offset + 3] * 2 ** 8 +
        pool[offset + 4]) %
      100000;
    blocks.push(String(value).padStart(5, '0'));
  }

  const shortHex = Array.from(hash.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');

  return {
    digits: blocks.join(' '),
    blocks,
    shortHex,
  };
}

/**
 * Encodes structured message content (text + optional attachment) before AES-GCM encryption
 * so filenames, MIME types, and file bytes remain completely hidden from the server.
 */
export function encodeMessagePayload({ text = '', attachment = null }) {
  if (!attachment) {
    return text;
  }
  return JSON.stringify({
    __cipherchat: 1,
    text,
    attachment,
  });
}

/**
 * Decodes decrypted plaintext back into { text, attachment }.
 */
export function decodeMessagePayload(plaintext) {
  if (typeof plaintext !== 'string') {
    return { text: '', attachment: null };
  }
  if (plaintext.startsWith('{')) {
    try {
      const parsed = JSON.parse(plaintext);
      if (parsed && parsed.__cipherchat === 1) {
        return {
          text: typeof parsed.text === 'string' ? parsed.text : '',
          attachment: parsed.attachment || null,
        };
      }
    } catch {
      // Treat as ordinary text if not valid JSON
    }
  }
  return { text: plaintext, attachment: null };
}
