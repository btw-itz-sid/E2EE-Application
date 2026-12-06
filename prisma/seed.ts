import { PrismaClient } from '@prisma/client';
import { hashPassword, computeKeyFingerprintServer } from '../apps/server/src/services/security.js';
import { loadConfig } from '../apps/server/src/config/env.js';
import { createDatabase } from '../apps/server/src/db/prisma.js';
import crypto from 'node:crypto';

function generateSeedKeyPair() {
  const { publicKey: ecdhPub } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { publicKey: ecdsaPub } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdhPublicJwk = ecdhPub.export({ format: 'jwk' }) as Record<string, string>;
  const ecdsaPublicJwk = ecdsaPub.export({ format: 'jwk' }) as Record<string, string>;
  return {
    ecdhPublicJwk: { kty: 'EC', crv: 'P-256', x: ecdhPublicJwk.x!, y: ecdhPublicJwk.y! },
    ecdsaPublicJwk: { kty: 'EC', crv: 'P-256', x: ecdsaPublicJwk.x!, y: ecdsaPublicJwk.y! },
  };
}

async function seedUser(
  prisma: PrismaClient,
  input: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    role: 'USER' | 'ADMIN';
    bio: string;
  }
) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    include: { devices: true, publicKeys: { where: { isActive: true } } },
  });
  if (existing) {
    if (existing.publicKeys.length === 0) {
      const { ecdhPublicJwk, ecdsaPublicJwk } = generateSeedKeyPair();
      const fingerprint = computeKeyFingerprintServer(ecdhPublicJwk, ecdsaPublicJwk);
      const device =
        existing.devices[0] ??
        (await prisma.device.create({
          data: {
            userId: existing.id,
            deviceName: 'Seeded Demo Device',
            fingerprint: `seed-${input.username}`,
          },
        }));
      await prisma.publicKey.create({
        data: {
          userId: existing.id,
          deviceId: device.id,
          ecdhPublicJwk,
          ecdsaPublicJwk,
          fingerprint,
          keyVersion: 1,
          isActive: true,
        },
      });
    }
    return existing;
  }

  const passwordHash = await hashPassword(input.password);
  const { ecdhPublicJwk, ecdsaPublicJwk } = generateSeedKeyPair();
  const fingerprint = computeKeyFingerprintServer(ecdhPublicJwk, ecdsaPublicJwk);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      username: input.username,
      displayName: input.displayName,
      passwordHash,
      role: input.role,
      bio: input.bio,
      emailVerified: true,
      devices: {
        create: {
          deviceName: 'Seeded Demo Device',
          fingerprint: `seed-${input.username}`,
        },
      },
    },
    include: { devices: true },
  });

  if (user.devices[0]) {
    await prisma.publicKey.create({
      data: {
        userId: user.id,
        deviceId: user.devices[0].id,
        ecdhPublicJwk,
        ecdsaPublicJwk,
        fingerprint,
        keyVersion: 1,
        isActive: true,
      },
    });
  }

  return user;
}

async function main() {
  const config = loadConfig();
  const db = await createDatabase(config);
  try {
    const alice = await seedUser(db.prisma, {
      email: 'alice@cipherchat.demo',
      username: 'alice_demo',
      displayName: 'Alice Demo',
      password: 'CipherUser!2026',
      role: 'USER',
      bio: 'Cryptography Researcher (Demo User)',
    });

    const bob = await seedUser(db.prisma, {
      email: 'bob@cipherchat.demo',
      username: 'bob_demo',
      displayName: 'Bob Demo',
      password: 'CipherUser!2026',
      role: 'USER',
      bio: 'Distributed Systems Student (Demo User)',
    });

    await seedUser(db.prisma, {
      email: 'admin@cipherchat.demo',
      username: 'cipher_admin',
      displayName: 'System Administrator',
      password: 'CipherAdmin!2026',
      role: 'ADMIN',
      bio: 'Platform Moderator (Zero-Knowledge Admin)',
    });

    // Establish mutual demo contact relationship between Alice & Bob
    await db.prisma.contact.upsert({
      where: { ownerId_peerId: { ownerId: alice.id, peerId: bob.id } },
      update: {},
      create: { ownerId: alice.id, peerId: bob.id },
    });
    await db.prisma.contact.upsert({
      where: { ownerId_peerId: { ownerId: bob.id, peerId: alice.id } },
      update: {},
      create: { ownerId: bob.id, peerId: alice.id },
    });

    console.log('Seeded fictional CipherChat demo users cleanly.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
