import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';

function makeDummyKeys() {
  const { publicKey: ecdhPub } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { publicKey: ecdsaPub } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    ecdhPublicJwk: ecdhPub.export({ format: 'jwk' }),
    ecdsaPublicJwk: ecdsaPub.export({ format: 'jwk' }),
  };
}

describe('E2EE Chat Server API', () => {
  let instance;
  let baseUrl;

  before(async () => {
    instance = createApp({
      port: 0,
      jwtSecret: 'test-jwt-secret-123456',
      saltPepper: 'test-pepper-123456',
      clientOrigin: '*',
      dbPath: ':memory:',
    });
    await new Promise((resolve) => {
      instance.server.listen(0, '127.0.0.1', () => {
        const addr = instance.server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await instance.close();
  });

  it('rejects registration if private key material ("d") is included in public JWK', async () => {
    const keys = makeDummyKeys();
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'baduser',
        displayName: 'Bad User',
        authSecret: 'client-derived-auth-secret-001',
        keySalt: 'c2FsdA==',
        bundleIv: 'aXY=',
        encryptedKeyBundle: 'ZW5j',
        ecdhPublicJwk: { ...keys.ecdhPublicJwk, d: 'leaked-private-key' },
        ecdsaPublicJwk: keys.ecdsaPublicJwk,
      }),
    });
    assert.equal(res.status, 400);
  });

  it('registers two users, prevents username enumeration, and returns zero-knowledge key bundle on login', async () => {
    const aliceKeys = makeDummyKeys();
    const bobKeys = makeDummyKeys();

    const regAlice = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice',
        displayName: 'Alice',
        authSecret: 'alice-derived-auth-secret-1234',
        keySalt: 'YWxpY2Utc2FsdC0xMjM0NTY=',
        bundleIv: 'YWxpY2UtaXYtMTIz',
        encryptedKeyBundle: 'YWxpY2UtYnVuZGxl',
        ...aliceKeys,
      }),
    });
    assert.equal(regAlice.status, 201);
    const aliceData = await regAlice.json();
    assert.ok(aliceData.token);
    assert.equal(aliceData.user.username, 'alice');

    const regBob = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'bob',
        displayName: 'Bob',
        authSecret: 'bob-derived-auth-secret-5678',
        keySalt: 'Ym9iLXNhbHQtNTY3ODkw',
        bundleIv: 'Ym9iLWl2LTU2Nw==',
        encryptedKeyBundle: 'Ym9iLWJ1bmRsZQ==',
        ...bobKeys,
      }),
    });
    assert.equal(regBob.status, 201);
    const bobData = await regBob.json();

    // Non-existent user should still receive a deterministic salt (prevents user enumeration)
    const unknownParams = await fetch(`${baseUrl}/api/auth/login-params`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nonexistent_user' }),
    });
    assert.equal(unknownParams.status, 200);
    const unknownBody = await unknownParams.json();
    assert.ok(unknownBody.keySalt);

    // Login Alice returns her encryptedKeyBundle & bundleIv
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice',
        authSecret: 'alice-derived-auth-secret-1234',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.encryptedKeyBundle, 'YWxpY2UtYnVuZGxl');
    assert.equal(loginBody.bundleIv, 'YWxpY2UtaXYtMTIz');

    // Directory lists Bob with public keys & unreadCount 0
    const usersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(usersRes.status, 200);
    const usersBody = await usersRes.json();
    assert.equal(usersBody.users.length, 1);
    assert.equal(usersBody.users[0].id, bobData.user.id);
    assert.equal(usersBody.users[0].ecdhPublicJwk.kty, 'EC');

    // Alice updates her profile displayName and bio
    const profileRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginBody.token}`,
      },
      body: JSON.stringify({ displayName: 'Alice M.', bio: 'Security Researcher' }),
    });
    assert.equal(profileRes.status, 200);
    const profileBody = await profileRes.json();
    assert.equal(profileBody.user.displayName, 'Alice M.');
    assert.equal(profileBody.user.bio, 'Security Researcher');

    // Deleting a non-existent message returns 404
    const delRes = await fetch(`${baseUrl}/api/messages/non-existent-id`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(delRes.status, 404);
  });
});
