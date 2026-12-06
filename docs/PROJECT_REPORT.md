# CipherChat — Final-Year Computer Science Capstone Report

## 1. Project Abstract
**CipherChat** (*Private by design. Secure by default.*) is a full-stack, real-time End-to-End Encrypted (E2EE) messaging web application designed using **Next.js (App Router, TypeScript)**, **Express + Socket.IO**, **PostgreSQL (Prisma ORM)**, **Redis**, **S3-compatible object storage**, and the browser **Web Crypto API**. Unlike conventional web chat platforms where the server decrypts or stores plaintext messages, CipherChat generates and persists non-extractable device keys (`ECDH P-256` and `ECDSA P-256`) inside browser `IndexedDB`, derives conversation-specific `AES-256-GCM` keys via `HKDF-SHA256`, authenticates message metadata using Additional Authenticated Data (AAD), and transmits only ciphertext and cryptographic metadata to the backend. The platform includes 1-on-1 encrypted chats, epoch-rotated encrypted groups, client-encrypted multimedia attachments, 60-digit Safety Number key verification, a zero-knowledge Security Center and Admin Dashboard, and **CipherLab**, an interactive synthetic encryption demonstration lab.

---

## 2. Introduction & Problem Statement
Traditional web messaging systems rely heavily on transport-layer encryption (`TLS`) while storing plaintext or server-decryptable payloads in central databases. This architecture exposes private communications to database breaches, insider threats, over-privileged administrators, and passive server compromise.

**Problem Statement:** How can a modern web messaging application provide real-time 1-on-1 and group communication, multimedia file sharing, and administrative abuse moderation while ensuring the server and database remain cryptographically blind to private message contents and attachment plaintexts?

---

## 3. Project Objectives
1. Implement client-side `ECDH P-256`, `HKDF-SHA256`, `AES-256-GCM`, and `ECDSA P-256` cryptography via the native Web Crypto API.
2. Persist device private keys locally in `IndexedDB` as non-extractable `CryptoKey` objects where supported, never transmitting private keys to the server.
3. Enforce strict authentication and authorization (`Argon2id`, HTTP-only JWT cookies, refresh token rotation, optional TOTP 2FA, and conversation membership checks).
4. Support real-time delivery, typing indicators, receipts, edits, deletes, reactions, encrypted file attachments, and epoch-rotated group keys.
5. Provide out-of-band 60-digit Safety Number verification and key-change warnings.
6. Build an educational demonstration tool (**CipherLab**) and zero-knowledge **Admin Dashboard**.

---

## 4. Literature Review Outline & Existing System Limitations

### Literature Review Outline
- **Transport vs. End-to-End Encryption:** Contrast between TLS-only web applications and E2EE systems (PGP, OTR, Signal Protocol).
- **Authenticated Encryption with Associated Data (AEAD):** NIST SP 800-38D (`AES-GCM`) for joint confidentiality and integrity.
- **Key Agreement & Derivation:** Elliptic Curve Diffie-Hellman (`NIST P-256`) and `RFC 5869` (`HKDF-SHA256`) context separation.
- **Web Browser Key Custody:** Capabilities and limitations of the W3C Web Crypto API and `IndexedDB` key handles vs. native mobile enclaves.

### Existing System Limitations
- Centralized chat systems expose plaintext to database dumps and administrative access.
- Simple symmetric chat demos frequently reuse nonces, omit metadata authentication (AAD), or store keys in `localStorage`.
- Many group chat implementations fail to rotate encryption keys when participants are removed.

---

## 5. Proposed System & Software Requirements Specification (SRS)

### Functional Requirements
- **FR1 — Auth & Sessions:** Registration, login, email verification, password reset, HTTP-only cookie refresh rotation, session revocation, optional TOTP 2FA.
- **FR2 — Key Management:** Device key pair generation, `IndexedDB` key persistence, public key directory, 60-digit Safety Numbers, key-change alerts.
- **FR3 — Real-Time 1:1 & Group Messaging:** Socket.IO real-time messaging, replies, edits, deletions, pins, encrypted reactions, receipts, archiving, muting, local search, and group key epoch rotation.
- **FR4 — Encrypted Attachments:** Client-side per-file `AES-256-GCM` encryption for images, PDFs, audio, voice notes, video, and general documents.
- **FR5 — Governance & Education:** CipherLab synthetic demo, Security Center, and role-protected zero-knowledge Admin Dashboard.

### Non-Functional Requirements
- **NFR1 — Confidentiality:** Zero plaintext private messages or private keys in PostgreSQL or S3 storage.
- **NFR2 — Integrity & Replay Protection:** `AES-256-GCM` auth tags, `ECDSA P-256` signatures, unique `(senderId, clientMessageId)` constraints.
- **NFR3 — Usability & Responsiveness:** Dark/light theme, desktop sidebar + mobile bottom navigation.
- **NFR4 — Security Hardening:** Strict TypeScript, Zod validation, Helmet + CSP headers, Argon2id, rate limiting.

---

## 6. Architecture, Diagrams & Encryption Workflow
All system diagrams—**System Architecture**, **ER Diagram (18 Prisma models)**, **Use Case Diagram**, **Sequence Diagram**, **Data Flow Diagram**, and **Encryption Workflow**—are documented with Mermaid diagrams in [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## 7. Threat Model & Security Limitations
Detailed threat mitigations and explicit non-claims are documented in [THREAT_MODEL.md](./THREAT_MODEL.md). In summary:
- This educational architecture uses static device ECDH P-256 keys and is **not** equivalent to the audited Signal Double Ratchet protocol (no per-message forward secrecy or post-compromise security).
- The server observes routing metadata (timestamps, user IDs, group sizes).
- Clearing browser storage or losing device keys makes historical messages inaccessible.
- Remote deletion removes server ciphertext but cannot guarantee removal of copies retained by recipients.
- Server-side malware scanners cannot inspect encrypted attachment payloads.

---

## 8. Testing Methodology & Actual Measured Results

### Testing Methodology
1. **Cryptographic Unit & Protocol Suite (`tests/integration/crypto.test.ts`):** Executed via Vitest using Web Crypto API to verify key generation, pairwise ECDH+HKDF derivation, AEAD encryption/decryption, wrong-key rejection, modified ciphertext rejection, 100-message nonce uniqueness, replay detection, 60-digit Safety Numbers, client file encryption, and group epoch key isolation.
2. **Full-Stack Integration Suite (`tests/integration/server.test.ts`):** Executed via Vitest + Supertest + `socket.io-client` against an embedded PostgreSQL (`PGlite` + Prisma ORM) server to verify registration, Argon2id + HTTP-only cookies, refresh token rotation, RBAC (`403` on non-admin), conversation access control (`403` on non-member), real-time Socket.IO delivery, replay rejection (`409`), group key rotation restricting removed member history, and explicit verification that known secret message and attachment plaintexts do not appear in PostgreSQL `EncryptedMessage` records or stored blob files.
3. **Static Typechecking & Production Build Verification:** Verified across `@cipherchat/shared`, `@cipherchat/crypto`, `@cipherchat/server`, and `@cipherchat/web`.

### Observed Measured Results (Executed in Workspace)
- **Vitest Cryptographic Suite (`tests/integration/crypto.test.ts`):** 6/6 tests passed in `275 ms`.
- **Vitest + Supertest Full-Stack Suite (`tests/integration/server.test.ts`):** 1/1 end-to-end integration test scenario passed in `1008 ms` (suite total `4598 ms` including embedded PostgreSQL startup).
- **Combined Test Run (`npm test`):** 2/2 test files passed, 7/7 tests passed in `9.27 s` total.
- **Next.js Production Build (`npm run build --workspace=@cipherchat/web`):** Compiled and statically generated 19 App Router routes cleanly (`12.4 s` compile phase).
- *Note:* Playwright end-to-end specs (`tests/e2e/app.spec.ts`) are authored for browser CI execution and were not executed in this headless environment without a running browser/server pair.

---

## 9. Future Scope & Conclusion

### Future Scope
- Implement X3DH pre-key bundles and Signal Double Ratchet for per-message forward secrecy and post-compromise healing.
- Multi-device key synchronization via passphrase-protected encrypted backup vaults or QR device linking.
- WebAuthn / Passkey hardware-backed authentication.

### Conclusion
CipherChat successfully demonstrates how modern full-stack web technologies and the native Web Crypto API can be combined to build a responsive, zero-knowledge messaging platform where cryptographic guarantees are enforced transparently at the browser boundary.

---

## 10. Viva Questions & Answers

1. **Q: Why does CipherChat use ECDH P-256 + HKDF-SHA256 instead of encrypting directly with the ECDH output?**
   - *A:* Raw Diffie-Hellman shared secrets do not have uniform randomness across the bitstring and should not be used directly as symmetric cipher keys. Passing the shared bits through `HKDF-SHA256` with conversation-specific salt and context (`info`) produces a uniformly random 256-bit `AES-GCM` key bound to that conversation.
2. **Q: Why is Additional Authenticated Data (AAD) passed into AES-256-GCM?**
   - *A:* AAD binds routing metadata (`conversationId|senderId|clientMessageId|version`) to the authentication tag without encrypting it, preventing an attacker or compromised server from re-routing a valid ciphertext into a different conversation or replaying it under another ID.
3. **Q: Why can't the server verify message authenticity on its own?**
   - *A:* The server never possesses private keys or shared symmetric keys. The sender signs `(AAD | Nonce | Ciphertext)` with their `ECDSA P-256` private key, allowing recipients to verify both origin authenticity and integrity locally.
4. **Q: What happens when a user is removed from an encrypted group?**
   - *A:* The group admin advances `currentKeyEpoch`, generates a new 256-bit `AES-GCM` group key, and wraps it exclusively for remaining active members. The backend also restricts message history queries to `createdAt <= member.removedAt`, preventing the removed user from reading future messages.
5. **Q: What happens if a user clears their browser storage (IndexedDB)?**
   - *A:* Because private keys are stored non-extractably inside IndexedDB and never uploaded to the backend, clearing site storage permanently deletes those device keys, making previously encrypted messages unreadable on that device.
6. **Q: How is CipherChat different from the Signal Protocol?**
   - *A:* CipherChat uses static per-device ECDH keys for pairwise conversations rather than ephemeral X3DH + Double Ratchet chains, so it does not provide per-message forward secrecy or post-compromise recovery.
