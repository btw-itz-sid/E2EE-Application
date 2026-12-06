# CipherChat Threat Model & Security Boundaries

## 1. Security Guarantees (What CipherChat Protects Against)

| Threat | Mitigation Implemented |
| :--- | :--- |
| **Passive Database / Storage Compromise** | Messages and attachment files are encrypted with AES-256-GCM client-side before upload. PostgreSQL and S3/local blob storage contain only ciphertext, nonces, and AAD. |
| **Administrator Snooping** | The `/admin` dashboard queries only aggregate counts, health metadata, audit logs, and abuse reports. Admins have no access to private keys or decrypted conversations. |
| **Ciphertext Tampering / Forgery** | AES-256-GCM authenticates ciphertext, nonce, and metadata AAD (`conversationId\|senderId\|clientMessageId\|version`), paired with ECDSA P-256 sender signatures. |
| **Public-Key Substitution (MITM)** | Users compare 60-digit Safety Numbers out-of-band on `/verify` or inside chats; key fingerprint changes trigger explicit warning alerts. |
| **Replay & Duplicate Injection** | Unique `(senderId, clientMessageId)` database constraint and client-side `ReplayGuard` block replayed envelopes. |
| **Removed Group Member Access** | Group membership removal advances `currentKeyEpoch`, distributes the new AES-256-GCM group key only to remaining members, and restricts message history queries to `createdAt <= member.removedAt`. |
| **Credential Brute Force & Token Theft** | Passwords hashed with Argon2id, HTTP-only cookies (`cc_access`, `cc_refresh`), refresh token rotation with reuse detection, optional TOTP 2FA, and rate limiting. |

---

## 2. Explicit Security Limitations & Honest Scope

1. **Not Equivalent to the Audited Signal Protocol:**
   - CipherChat uses static per-device ECDH P-256 identity keys for pairwise chats rather than X3DH + Double Ratchet. Therefore, it **does not** provide per-message forward secrecy or post-compromise healing if a long-term device private key is extracted.
2. **Metadata Visibility:**
   - The server still observes routing metadata: sender/recipient IDs, conversation membership, message timestamps, message sizes, online presence, and IP addresses.
3. **Browser / Endpoint Trust:**
   - Web-based E2EE depends on endpoint integrity and strict Content Security Policy (CSP). Malicious browser extensions or compromised client scripts could access decrypted content in memory.
4. **Device Key Loss:**
   - Non-extractable private keys live in browser IndexedDB. Clearing browser site data or losing the device makes previously encrypted history unrecoverable on that device.
5. **Remote Deletion & Malware Scanning:**
   - Remote message deletion clears ciphertext on the server, but cannot erase copies or screenshots already saved by recipients.
   - Server-side malware scanners cannot inspect encrypted attachment payloads.
