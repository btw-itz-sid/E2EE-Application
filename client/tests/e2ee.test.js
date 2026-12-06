import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import {
  computeKeyFingerprint,
  computeSafetyNumber,
  decodeMessagePayload,
  decryptKeyBundle,
  deriveAuthAndKek,
  deriveConversationKey,
  encodeMessagePayload,
  encryptAndSignMessage,
  encryptKeyBundle,
  generateIdentityKeyPairs,
  randomSaltBase64,
  verifyAndDecryptMessage,
} from '../src/crypto/e2ee.js';

describe('Web Crypto E2EE Engine', () => {
  it('derives authSecret and KEK, wraps and unwraps private keys cleanly', async () => {
    const salt = randomSaltBase64(16);
    const { authSecret, kek } = await deriveAuthAndKek('super-secret-passphrase', salt);
    assert.ok(authSecret.length > 20);

    const keys = await generateIdentityKeyPairs();
    const { bundleIv, encryptedKeyBundle } = await encryptKeyBundle(
      {
        ecdhPrivateJwk: keys.ecdhPrivateJwk,
        ecdsaPrivateJwk: keys.ecdsaPrivateJwk,
      },
      kek
    );

    const unwrapped = await decryptKeyBundle(encryptedKeyBundle, bundleIv, kek);
    assert.ok(unwrapped.ecdhPrivateKey);
    assert.ok(unwrapped.ecdsaPrivateKey);

    // Wrong password must fail AES-GCM decryption
    const { kek: wrongKek } = await deriveAuthAndKek('wrong-passphrase', salt);
    await assert.rejects(() => decryptKeyBundle(encryptedKeyBundle, bundleIv, wrongKek));
  });

  it('encrypts, signs, verifies, and decrypts messages between Alice and Bob and detects tampering', async () => {
    const alice = await generateIdentityKeyPairs();
    const bob = await generateIdentityKeyPairs();
    const aliceId = 'user-alice-1';
    const bobId = 'user-bob-2';
    const aliceFp = await computeKeyFingerprint(alice.ecdhPublicJwk, alice.ecdsaPublicJwk);

    const aliceKey = await deriveConversationKey(
      alice.ecdhPrivateKey,
      bob.ecdhPublicJwk,
      aliceId,
      bobId
    );
    const bobKey = await deriveConversationKey(
      bob.ecdhPrivateKey,
      alice.ecdhPublicJwk,
      bobId,
      aliceId
    );

    const payload = await encryptAndSignMessage({
      plaintext: 'Meet me at the library at 5 PM! 🔐',
      senderId: aliceId,
      recipientId: bobId,
      senderKeyFingerprint: aliceFp,
      conversationAesKey: aliceKey,
      myEcdsaPrivateKey: alice.ecdsaPrivateKey,
    });

    // Bob verifies and decrypts
    const decrypted = await verifyAndDecryptMessage({
      message: payload,
      conversationAesKey: bobKey,
      senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
    });
    assert.equal(decrypted.signatureValid, true);
    assert.equal(decrypted.plaintext, 'Meet me at the library at 5 PM! 🔐');

    // Tampered ciphertext must fail ECDSA signature verification
    const tampered = {
      ...payload,
      ciphertext: 'AAAA' + payload.ciphertext.slice(4),
    };
    const tamperedResult = await verifyAndDecryptMessage({
      message: tampered,
      conversationAesKey: bobKey,
      senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
    });
    assert.equal(tamperedResult.signatureValid, false);
    assert.equal(tamperedResult.plaintext, null);

    // Tampered AAD must fail immediately
    const rerouted = { ...payload, aad: `${payload.id}|evil|${bobId}|${payload.timestamp}` };
    const reroutedResult = await verifyAndDecryptMessage({
      message: rerouted,
      conversationAesKey: bobKey,
      senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
    });
    assert.equal(reroutedResult.signatureValid, false);
    assert.equal(reroutedResult.plaintext, null);
  });

  it('produces identical 60-digit Safety Numbers for both peers', async () => {
    const alice = await generateIdentityKeyPairs();
    const bob = await generateIdentityKeyPairs();
    const userA = { id: 'aaa', ecdhPublicJwk: alice.ecdhPublicJwk, ecdsaPublicJwk: alice.ecdsaPublicJwk };
    const userB = { id: 'bbb', ecdhPublicJwk: bob.ecdhPublicJwk, ecdsaPublicJwk: bob.ecdsaPublicJwk };

    const safetyAB = await computeSafetyNumber(userA, userB);
    const safetyBA = await computeSafetyNumber(userB, userA);

    assert.equal(safetyAB.blocks.length, 12);
    assert.equal(safetyAB.digits, safetyBA.digits);
    assert.equal(safetyAB.shortHex, safetyBA.shortHex);
  });

  it('encodes and decodes encrypted file attachments cleanly', async () => {
    const encoded = encodeMessagePayload({
      text: 'Confidential report attached',
      attachment: {
        name: 'report.pdf',
        mimeType: 'application/pdf',
        size: 12,
        dataBase64: 'SGVsbG8gd29ybGQ=',
      },
    });
    const decoded = decodeMessagePayload(encoded);
    assert.equal(decoded.text, 'Confidential report attached');
    assert.equal(decoded.attachment.name, 'report.pdf');
    assert.equal(decoded.attachment.dataBase64, 'SGVsbG8gd29ybGQ=');

    // Plain text fallback remains backwards compatible
    const plain = decodeMessagePayload('Just a plain message');
    assert.equal(plain.text, 'Just a plain message');
    assert.equal(plain.attachment, null);
  });
});
