import type { DeviceKeyMaterial, PublicEcJwk } from '@cipherchat/crypto';

const DB_NAME = 'cipherchat_keystore_v2';
const DB_VERSION = 1;
const STORE_DEVICE = 'device_meta';
const STORE_USER_KEYS = 'user_keys';
const STORE_GROUP_KEYS = 'group_keys';
const STORE_PEER_TRUST = 'peer_trust';

export interface StoredUserKeyRecord {
  userId: string;
  ecdhPrivateKey: CryptoKey;
  ecdsaPrivateKey: CryptoKey;
  ecdhPublicJwk: PublicEcJwk;
  ecdsaPublicJwk: PublicEcJwk;
  fingerprint: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DEVICE)) db.createObjectStore(STORE_DEVICE);
      if (!db.objectStoreNames.contains(STORE_USER_KEYS)) db.createObjectStore(STORE_USER_KEYS);
      if (!db.objectStoreNames.contains(STORE_GROUP_KEYS)) db.createObjectStore(STORE_GROUP_KEYS);
      if (!db.objectStoreNames.contains(STORE_PEER_TRUST)) db.createObjectStore(STORE_PEER_TRUST);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(store: string, key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as T | undefined) ?? null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function idbPut<T>(store: string, key: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function idbDelete(store: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function getOrCreateDeviceFingerprint(): Promise<string> {
  const existing = await idbGet<string>(STORE_DEVICE, 'device_fingerprint');
  if (existing) return existing;
  const fp = `web-${crypto.randomUUID()}`;
  await idbPut(STORE_DEVICE, 'device_fingerprint', fp);
  return fp;
}

export async function saveUserDeviceKeys(
  userId: string,
  material: DeviceKeyMaterial
): Promise<void> {
  const record: StoredUserKeyRecord = {
    userId,
    ecdhPrivateKey: material.ecdhPrivateKey,
    ecdsaPrivateKey: material.ecdsaPrivateKey,
    ecdhPublicJwk: material.ecdhPublicJwk,
    ecdsaPublicJwk: material.ecdsaPublicJwk,
    fingerprint: material.fingerprint,
  };
  await idbPut(STORE_USER_KEYS, userId, record);
}

export async function loadUserDeviceKeys(userId: string): Promise<StoredUserKeyRecord | null> {
  return idbGet<StoredUserKeyRecord>(STORE_USER_KEYS, userId);
}

export async function clearUserDeviceKeys(userId: string): Promise<void> {
  await idbDelete(STORE_USER_KEYS, userId);
}

export async function saveGroupEpochKey(
  conversationId: string,
  epoch: number,
  groupKey: CryptoKey
): Promise<void> {
  await idbPut(STORE_GROUP_KEYS, `${conversationId}:${epoch}`, groupKey);
}

export async function loadGroupEpochKey(
  conversationId: string,
  epoch: number
): Promise<CryptoKey | null> {
  return idbGet<CryptoKey>(STORE_GROUP_KEYS, `${conversationId}:${epoch}`);
}

export async function saveLocalPeerTrust(
  ownerId: string,
  peerId: string,
  fingerprint: string | null
): Promise<void> {
  await idbPut(STORE_PEER_TRUST, `${ownerId}:${peerId}`, {
    fingerprint,
    verifiedAt: fingerprint ? Date.now() : null,
  });
}

export async function loadLocalPeerTrust(
  ownerId: string,
  peerId: string
): Promise<{ fingerprint: string | null; verifiedAt: number | null } | null> {
  return idbGet(STORE_PEER_TRUST, `${ownerId}:${peerId}`);
}
