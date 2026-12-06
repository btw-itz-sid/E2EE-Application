/**
 * IndexedDB storage for non-extractable runtime CryptoKeys and verified peer fingerprints.
 */

const DB_NAME = 'cipherchat_keystore_v1';
const DB_VERSION = 1;
const STORE_KEYS = 'runtime_keys';
const STORE_TRUSTED = 'trusted_peers';

function openKeyDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS);
      }
      if (!db.objectStoreNames.contains(STORE_TRUSTED)) {
        db.createObjectStore(STORE_TRUSTED);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveRuntimeKeys(userId, { ecdhPrivateKey, ecdsaPrivateKey }) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, 'readwrite');
    tx.objectStore(STORE_KEYS).put({ ecdhPrivateKey, ecdsaPrivateKey }, userId);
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

export async function loadRuntimeKeys(userId) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, 'readonly');
    const req = tx.objectStore(STORE_KEYS).get(userId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function clearRuntimeKeys(userId) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, 'readwrite');
    if (userId) {
      tx.objectStore(STORE_KEYS).delete(userId);
    } else {
      tx.objectStore(STORE_KEYS).clear();
    }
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

export async function setPeerTrust(ownerUserId, peerId, record) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TRUSTED, 'readwrite');
    tx.objectStore(STORE_TRUSTED).put(record, `${ownerUserId}:${peerId}`);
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

export async function getPeerTrust(ownerUserId, peerId) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TRUSTED, 'readonly');
    const req = tx.objectStore(STORE_TRUSTED).get(`${ownerUserId}:${peerId}`);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}
