import { describe, expect, it } from 'vitest';
import {
  computeSafetyNumber,
  decryptDownloadedFile,
  derivePairwiseConversationKey,
  encryptAndSignPayload,
  encryptFileForUpload,
  generateDeviceKeys,
  generateGroupEpochKey,
  ReplayGuard,
  runCipherLabDemo,
  unwrapGroupKeyFromPeer,
  verifyAndDecryptPayload,
  wrapGroupKeyForPeer,
} from '../../packages/crypto/src/index.ts';

describe('@cipherchat/crypto security & protocol suite', () => {
  it('encrypts, signs, and decrypts direct messages and rejects wrong keys or modified ciphertext', async () => {
    const alice = await generateDeviceKeys();
    const bob = await generateDeviceKeys();
    const eve = await generateDeviceKeys();
    const convId = '11111111-1111-4111-8111-111111111111';

    const aliceKey = await derivePairwiseConversationKey({
      myEcdhPrivateKey: alice.ecdhPrivateKey,
      peerEcdhPublicJwk: bob.ecdhPublicJwk,
      conversationId: convId,
    });
    const bobKey = await derivePairwiseConversationKey({
      myEcdhPrivateKey: bob.ecdhPrivateKey,
      peerEcdhPublicJwk: alice.ecdhPublicJwk,
      conversationId: convId,
    });
    const eveKey = await derivePairwiseConversationKey({
      myEcdhPrivateKey: eve.ecdhPrivateKey,
      peerEcdhPublicJwk: alice.ecdhPublicJwk,
      conversationId: convId,
    });

    const aad = `${convId}|alice|msg-1|AES-256-GCM-v1`;
    const enc = await encryptAndSignPayload({
      plaintext: 'Top secret capstone payload',
      aesKey: aliceKey,
      ecdsaPrivateKey: alice.ecdsaPrivateKey,
      aad,
    });

    // Authorized decryption succeeds
    const dec = await verifyAndDecryptPayload({
      ciphertext: enc.ciphertext,
      nonce: enc.nonce,
      aad: enc.aad,
      signature: enc.signature,
      senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
      aesKey: bobKey,
    });
    expect(dec.signatureValid).toBe(true);
    expect(dec.plaintext).toBe('Top secret capstone payload');

    // Incorrect key fails decryption
    const wrongKeyDec = await verifyAndDecryptPayload({
      ciphertext: enc.ciphertext,
      nonce: enc.nonce,
      aad: enc.aad,
      signature: enc.signature,
      senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
      aesKey: eveKey,
    });
    expect(wrongKeyDec.plaintext).toBeNull();

    // Modified ciphertext fails verification
    const modified = await verifyAndDecryptPayload({
      ciphertext: `AAAA${enc.ciphertext.slice(4)}`,
      nonce: enc.nonce,
      aad: enc.aad,
      signature: enc.signature,
      senderEcdsaPublicJwk: alice.ecdsaPublicJwk,
      aesKey: bobKey,
    });
    expect(modified.signatureValid).toBe(false);
    expect(modified.plaintext).toBeNull();
  });

  it('enforces unique nonces across encryptions and detects replayed message IDs', async () => {
    const alice = await generateDeviceKeys();
    const bob = await generateDeviceKeys();
    const key = await derivePairwiseConversationKey({
      myEcdhPrivateKey: alice.ecdhPrivateKey,
      peerEcdhPublicJwk: bob.ecdhPublicJwk,
      conversationId: 'conv-nonce-test',
    });

    const nonces = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const env = await encryptAndSignPayload({
        plaintext: `msg-${i}`,
        aesKey: key,
        ecdsaPrivateKey: alice.ecdsaPrivateKey,
        aad: `conv-nonce-test|alice|${i}|AES-256-GCM-v1`,
      });
      nonces.add(env.nonce);
    }
    expect(nonces.size).toBe(100);

    const replay = new ReplayGuard();
    expect(replay.register('alice', 'client-msg-1')).toBe(true);
    expect(replay.register('alice', 'client-msg-1')).toBe(false);
  });

  it('produces symmetric 60-digit Safety Numbers that change on key replacement', async () => {
    const alice = await generateDeviceKeys();
    const bob = await generateDeviceKeys();
    const bobReplacement = await generateDeviceKeys();

    const s1 = await computeSafetyNumber(
      { id: 'u1', ecdhPublicJwk: alice.ecdhPublicJwk, ecdsaPublicJwk: alice.ecdsaPublicJwk },
      { id: 'u2', ecdhPublicJwk: bob.ecdhPublicJwk, ecdsaPublicJwk: bob.ecdsaPublicJwk }
    );
    const s2 = await computeSafetyNumber(
      { id: 'u2', ecdhPublicJwk: bob.ecdhPublicJwk, ecdsaPublicJwk: bob.ecdsaPublicJwk },
      { id: 'u1', ecdhPublicJwk: alice.ecdhPublicJwk, ecdsaPublicJwk: alice.ecdsaPublicJwk }
    );
    const sReplaced = await computeSafetyNumber(
      { id: 'u1', ecdhPublicJwk: alice.ecdhPublicJwk, ecdsaPublicJwk: alice.ecdsaPublicJwk },
      {
        id: 'u2',
        ecdhPublicJwk: bobReplacement.ecdhPublicJwk,
        ecdsaPublicJwk: bobReplacement.ecdsaPublicJwk,
      }
    );

    expect(s1.digits).toBe(s2.digits);
    expect(s1.blocks).toHaveLength(12);
    expect(sReplaced.digits).not.toBe(s1.digits);
  });

  it('encrypts and decrypts file attachments client-side without exposing plaintext', async () => {
    const original = new TextEncoder().encode('SECRET_ATTACHMENT_BINARY_CONTENT_12345');
    const enc = await encryptFileForUpload(original);

    expect(new TextDecoder().decode(enc.encryptedBytes)).not.toContain('SECRET_ATTACHMENT');
    const dec = await decryptDownloadedFile({
      encryptedBytes: enc.encryptedBytes,
      fileKeyBase64: enc.fileKeyBase64,
      fileNonceBase64: enc.fileNonceBase64,
    });
    expect(new TextDecoder().decode(dec)).toBe('SECRET_ATTACHMENT_BINARY_CONTENT_12345');
  });

  it('supports group epoch key wrapping and isolates rotated epoch keys from removed members', async () => {
    const admin = await generateDeviceKeys();
    const member = await generateDeviceKeys();
    const removed = await generateDeviceKeys();
    const groupId = '22222222-2222-4222-8222-222222222222';

    const epoch2 = await generateGroupEpochKey();
    const memberEnvelope = await wrapGroupKeyForPeer({
      rawGroupKeyBase64: epoch2.rawGroupKeyBase64,
      myEcdhPrivateKey: admin.ecdhPrivateKey,
      peerEcdhPublicJwk: member.ecdhPublicJwk,
      conversationId: groupId,
      epoch: 2,
      recipientUserId: 'member-id',
    });

    // Authorized member unwraps Epoch 2 key
    const memberUnwrapped = await unwrapGroupKeyFromPeer({
      wrappedKeyCiphertext: memberEnvelope.wrappedKeyCiphertext,
      nonce: memberEnvelope.nonce,
      aad: memberEnvelope.aad,
      myEcdhPrivateKey: member.ecdhPrivateKey,
      senderEcdhPublicJwk: admin.ecdhPublicJwk,
      conversationId: groupId,
    });

    // Removed member cannot unwrap memberEnvelope
    await expect(
      unwrapGroupKeyFromPeer({
        wrappedKeyCiphertext: memberEnvelope.wrappedKeyCiphertext,
        nonce: memberEnvelope.nonce,
        aad: memberEnvelope.aad,
        myEcdhPrivateKey: removed.ecdhPrivateKey,
        senderEcdhPublicJwk: admin.ecdhPublicJwk,
        conversationId: groupId,
      })
    ).rejects.toThrow();

    const encMsg = await encryptAndSignPayload({
      plaintext: 'Post-removal group message',
      aesKey: epoch2.groupKey,
      ecdsaPrivateKey: admin.ecdsaPrivateKey,
      aad: `${groupId}|admin|msg-epoch2|AES-256-GCM-v1`,
    });

    const dec = await verifyAndDecryptPayload({
      ciphertext: encMsg.ciphertext,
      nonce: encMsg.nonce,
      aad: encMsg.aad,
      signature: encMsg.signature,
      senderEcdsaPublicJwk: admin.ecdsaPublicJwk,
      aesKey: memberUnwrapped,
    });
    expect(dec.plaintext).toBe('Post-removal group message');
  });

  it('runs CipherLab synthetic demonstration cleanly', async () => {
    const demo = await runCipherLabDemo('Hello CipherLab!');
    expect(demo.signatureValid).toBe(true);
    expect(demo.recoveredPlaintext).toBe('Hello CipherLab!');
    expect(demo.ciphertextBase64).not.toContain('Hello CipherLab');
  });
});
