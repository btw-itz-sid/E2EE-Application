import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  computeKeyFingerprint,
  decryptKeyBundle,
  deriveAuthAndKek,
  encryptKeyBundle,
  generateIdentityKeyPairs,
  randomSaltBase64,
} from '../crypto/e2ee.js';
import { clearRuntimeKeys, loadRuntimeKeys, saveRuntimeKeys } from '../crypto/keyStore.js';
import { api, clearSession, getStoredToken, getStoredUser, saveSession } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getStoredToken());
  const [runtimeKeys, setRuntimeKeys] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [cryptoStatus, setCryptoStatus] = useState('');

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      const storedToken = getStoredToken();
      const storedUser = getStoredUser();
      if (!storedToken || !storedUser) {
        if (active) setInitializing(false);
        return;
      }
      try {
        const [{ user: freshUser }, keys] = await Promise.all([
          api.me(),
          loadRuntimeKeys(storedUser.id),
        ]);
        if (!keys) {
          // Token exists but runtime keys were cleared -> require fresh unlock via login
          clearSession();
          if (active) {
            setUser(null);
            setToken(null);
            setRuntimeKeys(null);
          }
        } else if (active) {
          saveSession(storedToken, freshUser);
          setUser(freshUser);
          setToken(storedToken);
          setRuntimeKeys(keys);
        }
      } catch {
        clearSession();
        if (active) {
          setUser(null);
          setToken(null);
          setRuntimeKeys(null);
        }
      } finally {
        if (active) setInitializing(false);
      }
    }
    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const register = useCallback(async ({ username, displayName, password }) => {
    setCryptoStatus('Deriving PBKDF2-SHA256 keys (210,000 rounds)...');
    const keySalt = randomSaltBase64(16);
    const { authSecret, kek } = await deriveAuthAndKek(password, keySalt);

    setCryptoStatus('Generating ECDH & ECDSA P-256 identity key pairs...');
    const keys = await generateIdentityKeyPairs();

    setCryptoStatus('Encrypting private key bundle locally (AES-256-GCM)...');
    const { bundleIv, encryptedKeyBundle } = await encryptKeyBundle(
      {
        ecdhPrivateJwk: keys.ecdhPrivateJwk,
        ecdsaPrivateJwk: keys.ecdsaPrivateJwk,
      },
      kek
    );

    // Ensure local fingerprint calculation works cleanly
    await computeKeyFingerprint(keys.ecdhPublicJwk, keys.ecdsaPublicJwk);

    setCryptoStatus('Registering public keys with server...');
    const res = await api.register({
      username,
      displayName,
      authSecret,
      keySalt,
      bundleIv,
      encryptedKeyBundle,
      ecdhPublicJwk: keys.ecdhPublicJwk,
      ecdsaPublicJwk: keys.ecdsaPublicJwk,
    });

    const activeKeys = {
      ecdhPrivateKey: keys.ecdhPrivateKey,
      ecdsaPrivateKey: keys.ecdsaPrivateKey,
    };

    await saveRuntimeKeys(res.user.id, activeKeys);
    saveSession(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    setRuntimeKeys(activeKeys);
    setCryptoStatus('');
    return res.user;
  }, []);

  const login = useCallback(async ({ username, password }) => {
    setCryptoStatus('Fetching user salt & deriving PBKDF2-SHA256 keys...');
    const { keySalt } = await api.getLoginParams(username);
    const { authSecret, kek } = await deriveAuthAndKek(password, keySalt);

    setCryptoStatus('Authenticating & fetching encrypted key bundle...');
    const res = await api.login({ username, authSecret });

    setCryptoStatus('Unwrapping private keys locally in browser...');
    const activeKeys = await decryptKeyBundle(res.encryptedKeyBundle, res.bundleIv, kek);

    await saveRuntimeKeys(res.user.id, activeKeys);
    saveSession(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    setRuntimeKeys(activeKeys);
    setCryptoStatus('');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    const currentId = user?.id;
    clearSession();
    if (currentId) {
      await clearRuntimeKeys(currentId).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setRuntimeKeys(null);
  }, [user]);

  const updateProfile = useCallback(
    async ({ displayName, bio }) => {
      const res = await api.updateProfile({ displayName, bio });
      const currentToken = getStoredToken();
      if (currentToken) {
        saveSession(currentToken, res.user);
      }
      setUser(res.user);
      return res.user;
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        runtimeKeys,
        initializing,
        cryptoStatus,
        register,
        login,
        logout,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
