import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { loadConfig } from '../../apps/server/src/config/env.js';
import { createCipherChatServer } from '../../apps/server/src/app.js';
import {
  derivePairwiseConversationKey,
  encryptAndSignPayload,
  encryptFileForUpload,
  generateDeviceKeys,
  generateGroupEpochKey,
  verifyAndDecryptPayload,
  wrapGroupKeyForPeer,
} from '../../packages/crypto/src/index.ts';

describe.each(['local', 'postgres'] as const)('CipherChat Full-Stack Integration Tests (%s blobs)', (blobStorageDriver) => {
  let srv: Awaited<ReturnType<typeof createCipherChatServer>>;
  let baseUrl: string;

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      USE_EMBEDDED_PG: 'true',
      CLIENT_ORIGIN: '*',
      BLOB_STORAGE_DIR: './apps/server/data/test-blobs',
      BLOB_STORAGE_DRIVER: blobStorageDriver,
    });
    srv = await createCipherChatServer(config, { memoryDb: true });
    await new Promise<void>((resolve) => {
      srv.server.listen(0, '127.0.0.1', () => {
        const addr = srv.server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await srv.close();
  });

  it('registers users, enforces RBAC/conversation auth, delivers real-time E2EE messages & attachments, and never stores plaintext in PostgreSQL or blobs', async () => {
    const aliceAgent = request.agent(baseUrl);
    const bobAgent = request.agent(baseUrl);
    const eveAgent = request.agent(baseUrl);

    const aliceKeys = await generateDeviceKeys();
    const bobKeys = await generateDeviceKeys();
    const eveKeys = await generateDeviceKeys();

    const regAlice = await aliceAgent.post('/api/auth/register').send({
      email: 'alice.int@cipherchat.test',
      username: 'alice_int',
      displayName: 'Alice Integration',
      password: 'Password!1234',
      deviceName: 'Vitest Client',
      deviceFingerprint: 'fp-alice-1',
      ecdhPublicJwk: aliceKeys.ecdhPublicJwk,
      ecdsaPublicJwk: aliceKeys.ecdsaPublicJwk,
    });
    expect(regAlice.status).toBe(201);

    const regBob = await bobAgent.post('/api/auth/register').send({
      email: 'bob.int@cipherchat.test',
      username: 'bob_int',
      displayName: 'Bob Integration',
      password: 'Password!1234',
      deviceName: 'Vitest Client',
      deviceFingerprint: 'fp-bob-1',
      ecdhPublicJwk: bobKeys.ecdhPublicJwk,
      ecdsaPublicJwk: bobKeys.ecdsaPublicJwk,
    });
    expect(regBob.status).toBe(201);

    const regEve = await eveAgent.post('/api/auth/register').send({
      email: 'eve.int@cipherchat.test',
      username: 'eve_int',
      displayName: 'Eve Intruder',
      password: 'Password!1234',
      deviceName: 'Vitest Client',
      deviceFingerprint: 'fp-eve-1',
      ecdhPublicJwk: eveKeys.ecdhPublicJwk,
      ecdsaPublicJwk: eveKeys.ecdsaPublicJwk,
    });
    expect(regEve.status).toBe(201);

    // Non-admin user cannot access admin overview
    const adminForbidden = await aliceAgent.get('/api/admin/overview');
    expect(adminForbidden.status).toBe(403);

    // Alice & Bob start a direct conversation
    const convRes = await aliceAgent
      .post('/api/conversations/direct')
      .send({ peerId: regBob.body.user.id });
    expect(convRes.status).toBe(201);
    const convId = convRes.body.conversation.id as string;

    // Unauthorized Eve cannot read messages from Alice & Bob's conversation
    const unauthMsgs = await eveAgent.get(`/api/conversations/${convId}/messages`);
    expect(unauthMsgs.status).toBe(403);

    // Connect Bob via Socket.IO to verify real-time message delivery
    const bobSocket = ioClient(baseUrl, {
      auth: { token: regBob.body.accessToken },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve) => bobSocket.on('connect', () => resolve()));
    bobSocket.emit('conversation:join', { conversationId: convId });

    const knownSecretPlaintext = 'KNOWN_CAPSTONE_SECRET_PLAINTEXT_998877';
    const knownFilePlaintext = 'KNOWN_SECRET_FILE_BYTES_445566';

    const encFile = await encryptFileForUpload(new TextEncoder().encode(knownFilePlaintext));
    const uploadRes = await aliceAgent
      .post('/api/attachments/upload')
      .field('conversationId', convId)
      .field('nonce', encFile.fileNonceBase64)
      .field('sha256Ciphertext', encFile.sha256Ciphertext)
      .attach('file', Buffer.from(encFile.encryptedBytes), 'secret.bin');
    expect(uploadRes.status, JSON.stringify(uploadRes.body)).toBe(201);

    const aliceAesKey = await derivePairwiseConversationKey({
      myEcdhPrivateKey: aliceKeys.ecdhPrivateKey,
      peerEcdhPublicJwk: bobKeys.ecdhPublicJwk,
      conversationId: convId,
    });

    const clientMessageId = crypto.randomUUID();
    const aad = `${convId}|${regAlice.body.user.id}|${clientMessageId}|AES-256-GCM-v1`;
    const encMsg = await encryptAndSignPayload({
      plaintext: knownSecretPlaintext,
      aesKey: aliceAesKey,
      ecdsaPrivateKey: aliceKeys.ecdsaPrivateKey,
      aad,
    });

    const socketReceivedPromise = new Promise<{ ciphertext: string; nonce: string; aad: string }>(
      (resolve) => {
        bobSocket.once('message:new', (msg) => resolve(msg));
      }
    );

    const sendRes = await aliceAgent.post('/api/messages').send({
      conversationId: convId,
      clientMessageId,
      senderPublicKeyId: regAlice.body.publicKey.id,
      messageType: 'ATTACHMENT',
      ciphertext: encMsg.ciphertext,
      nonce: encMsg.nonce,
      signature: encMsg.signature,
      aad: encMsg.aad,
      encryptionVersion: encMsg.encryptionVersion,
      attachmentId: uploadRes.body.attachment.id,
    });
    expect(sendRes.status).toBe(201);

    // Replay check: duplicate clientMessageId must be rejected with 409
    const replayRes = await aliceAgent.post('/api/messages').send({
      conversationId: convId,
      clientMessageId,
      senderPublicKeyId: regAlice.body.publicKey.id,
      messageType: 'TEXT',
      ciphertext: encMsg.ciphertext,
      nonce: encMsg.nonce,
      signature: encMsg.signature,
      aad: encMsg.aad,
      encryptionVersion: encMsg.encryptionVersion,
    });
    expect(replayRes.status).toBe(409);

    const relayed = await socketReceivedPromise;
    bobSocket.disconnect();

    const bobAesKey = await derivePairwiseConversationKey({
      myEcdhPrivateKey: bobKeys.ecdhPrivateKey,
      peerEcdhPublicJwk: aliceKeys.ecdhPublicJwk,
      conversationId: convId,
    });
    const bobDec = await verifyAndDecryptPayload({
      ciphertext: relayed.ciphertext,
      nonce: relayed.nonce,
      aad: relayed.aad,
      signature: encMsg.signature,
      senderEcdsaPublicJwk: aliceKeys.ecdsaPublicJwk,
      aesKey: bobAesKey,
    });
    expect(bobDec.signatureValid).toBe(true);
    expect(bobDec.plaintext).toBe(knownSecretPlaintext);

    // CRITICAL PRIVACY PROOF: Known plaintext MUST NOT appear in PostgreSQL or stored attachment blobs
    const dbMessages = await srv.prisma.encryptedMessage.findMany({ where: { conversationId: convId } });
    expect(dbMessages).toHaveLength(1);
    expect(JSON.stringify(dbMessages)).not.toContain(knownSecretPlaintext);

    const storedBlob = await srv.storage.getEncryptedBlob(uploadRes.body.attachment.storageKey);
    expect(storedBlob.toString('utf8')).not.toContain(knownFilePlaintext);

    // Refresh token rotation works cleanly
    const refresh1 = await aliceAgent.post('/api/auth/refresh');
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.accessToken).toBeTruthy();

    // Group creation + key rotation removes Eve from future key envelopes & future messages
    const groupId = crypto.randomUUID();
    const epoch1 = await generateGroupEpochKey();
    const envBob = await wrapGroupKeyForPeer({
      rawGroupKeyBase64: epoch1.rawGroupKeyBase64,
      myEcdhPrivateKey: aliceKeys.ecdhPrivateKey,
      peerEcdhPublicJwk: bobKeys.ecdhPublicJwk,
      conversationId: groupId,
      epoch: 1,
      recipientUserId: regBob.body.user.id,
    });
    const envEve = await wrapGroupKeyForPeer({
      rawGroupKeyBase64: epoch1.rawGroupKeyBase64,
      myEcdhPrivateKey: aliceKeys.ecdhPrivateKey,
      peerEcdhPublicJwk: eveKeys.ecdhPublicJwk,
      conversationId: groupId,
      epoch: 1,
      recipientUserId: regEve.body.user.id,
    });

    const grpRes = await aliceAgent.post('/api/conversations/groups').send({
      id: groupId,
      name: 'Capstone E2EE Group',
      memberIds: [regBob.body.user.id, regEve.body.user.id],
      keyEnvelopes: [
        { recipientUserId: regBob.body.user.id, senderPublicKeyId: regAlice.body.publicKey.id, ...envBob },
        { recipientUserId: regEve.body.user.id, senderPublicKeyId: regAlice.body.publicKey.id, ...envEve },
      ],
    });
    expect(grpRes.status).toBe(201);

    // Rotate key to Epoch 2 and remove Eve
    const epoch2 = await generateGroupEpochKey();
    const envBob2 = await wrapGroupKeyForPeer({
      rawGroupKeyBase64: epoch2.rawGroupKeyBase64,
      myEcdhPrivateKey: aliceKeys.ecdhPrivateKey,
      peerEcdhPublicJwk: bobKeys.ecdhPublicJwk,
      conversationId: groupId,
      epoch: 2,
      recipientUserId: regBob.body.user.id,
    });

    const rotateRes = await aliceAgent.patch(`/api/conversations/groups/${groupId}/members`).send({
      removeUserIds: [regEve.body.user.id],
      addUserIds: [],
      newKeyEpoch: 2,
      keyEnvelopes: [
        { recipientUserId: regBob.body.user.id, senderPublicKeyId: regAlice.body.publicKey.id, ...envBob2 },
      ],
    });
    expect(rotateRes.status).toBe(200);

    // Send an Epoch 2 message after Eve was removed
    const postRemovalMsgId = crypto.randomUUID();
    const encPost = await encryptAndSignPayload({
      plaintext: 'POST_REMOVAL_SECRET',
      aesKey: epoch2.groupKey,
      ecdsaPrivateKey: aliceKeys.ecdsaPrivateKey,
      aad: `${groupId}|${regAlice.body.user.id}|${postRemovalMsgId}|AES-256-GCM-v1`,
    });
    await aliceAgent.post('/api/messages').send({
      conversationId: groupId,
      clientMessageId: postRemovalMsgId,
      senderPublicKeyId: regAlice.body.publicKey.id,
      messageType: 'TEXT',
      ciphertext: encPost.ciphertext,
      nonce: encPost.nonce,
      signature: encPost.signature,
      aad: encPost.aad,
      groupKeyEpoch: 2,
    });

    // Eve's message history query must NOT include messages sent after her removal
    const eveHistory = await eveAgent.get(`/api/conversations/${groupId}/messages`);
    expect(eveHistory.status).toBe(200);
    expect(eveHistory.body.messages.some((m: { clientMessageId: string }) => m.clientMessageId === postRemovalMsgId)).toBe(
      false
    );
  });
});
