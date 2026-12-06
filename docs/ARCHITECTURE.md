# CipherChat System Architecture

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph ClientA["Sender Browser (Next.js + @cipherchat/crypto)"]
    UI_A["Next.js App Router UI"]
    Crypto_A["Web Crypto API (ECDH / HKDF / AES-GCM / ECDSA)"]
    IDB_A["IndexedDB (Non-extractable CryptoKeys)"]
  end

  subgraph Backend["API & Real-Time Tier (Express + Socket.IO)"]
    REST["REST Controllers + Zod + Helmet CSP"]
    WS["Socket.IO Gateway (JWT Auth)"]
    Redis["Redis / Memory Cache (Presence & Rate Limit)"]
  end

  subgraph Storage["Zero-Knowledge Persistence"]
    PG["PostgreSQL (Prisma ORM - Ciphertext & Metadata)"]
    S3["S3 / MinIO / Encrypted Blob Store"]
  end

  subgraph ClientB["Recipient Browser (Next.js + @cipherchat/crypto)"]
    UI_B["Next.js App Router UI"]
    Crypto_B["Web Crypto API (Decrypt & Verify)"]
    IDB_B["IndexedDB (Device Keys)"]
  end

  UI_A --> Crypto_A
  Crypto_A <--> IDB_A
  UI_A -- "HTTPS (Ciphertext + Nonce + AAD + Sig)" --> REST
  UI_A -- "WSS (Encrypted Envelope)" --> WS
  Crypto_A -- "Encrypted File Bytes" --> REST
  REST --> PG
  REST --> S3
  REST <--> Redis
  WS <--> Redis
  WS -- "Encrypted Envelope" --> UI_B
  REST -- "Encrypted History & Blobs" --> UI_B
  UI_B --> Crypto_B
  Crypto_B <--> IDB_B
```

## 2. Database Entity-Relationship (ER) Diagram

```mermaid
erDiagram
  User ||--o{ Device : owns
  User ||--o{ UserSession : has
  User ||--o{ PublicKey : publishes
  User ||--o{ Contact : manages
  User ||--o{ ContactRequest : sends_or_receives
  User ||--o{ BlockedUser : blocks
  User ||--o{ Notification : receives
  User ||--o{ SecurityEvent : triggers
  User ||--o{ AuditLog : performs
  User ||--o{ AbuseReport : files
  Device ||--o{ PublicKey : binds
  Device ||--o{ UserSession : backs
  Conversation ||--o{ ConversationMember : contains
  Conversation ||--o{ EncryptedMessage : stores
  Conversation ||--o{ GroupKeyEnvelope : distributes
  EncryptedMessage ||--o{ MessageReceipt : tracks
  EncryptedMessage ||--o{ MessageReaction : collects
  EncryptedMessage ||--o{ EncryptedAttachment : references
```

## 3. Use Case Diagram

```mermaid
flowchart TB
  User(("Authenticated User"))
  Admin(("Administrator"))

  User --> UC1["Register & Generate Device Keys"]
  User --> UC2["Verify Safety Numbers (MITM Check)"]
  User --> UC3["Send / Edit / Delete 1-on-1 E2EE Messages"]
  User --> UC4["Create Encrypted Groups & Rotate Epoch Keys"]
  User --> UC5["Share Client-Encrypted Attachments & Voice Notes"]
  User --> UC6["Manage 2FA, Privacy & Active Sessions"]
  User --> UC7["Run Synthetic Demo in CipherLab"]
  User --> UC8["Submit Abuse Report (Optional Disclosure)"]

  Admin --> AD1["View System Health & Aggregate Counts"]
  Admin --> AD2["Suspend / Unsuspend User Accounts"]
  Admin --> AD3["Review Abuse Reports & Audit Logs"]
```

## 4. Direct E2EE Messaging Sequence Diagram

```mermaid
sequenceDiagram
  autonumber
  participant Alice as Alice Browser
  participant Server as Express / Socket.IO
  participant DB as PostgreSQL (Prisma)
  participant Bob as Bob Browser

  Alice->>Alice: Generate ECDH/ECDSA P-256 keys (IndexedDB)
  Alice->>Server: Register + upload PublicKeys only
  Server->>DB: Store User + Argon2id hash + PublicKeys
  Alice->>Server: POST /conversations/direct (peerId=Bob)
  Alice->>Alice: ECDH(Alice_priv, Bob_pub) -> HKDF -> AES-256-GCM key
  Alice->>Alice: Generate 96-bit CSPRNG nonce + AAD
  Alice->>Alice: Encrypt plaintext + ECDSA sign(AAD|nonce|ciphertext)
  Alice->>Server: socket.emit("message:send", ciphertext, nonce, aad, sig)
  Server->>DB: Insert EncryptedMessage (NO plaintext)
  Server-->>Bob: socket.emit("message:new", ciphertext, nonce, aad, sig)
  Bob->>Bob: Verify ECDSA sig + AAD -> Decrypt with derived AES-256-GCM key
```

## 5. Data Flow Diagram (DFD) & Encryption Workflow

```mermaid
flowchart TD
  P["Plaintext Message / File Bytes"] --> K["Pairwise ECDH + HKDF-SHA256 / Group Epoch AES-256-GCM Key"]
  N["96-bit CSPRNG Nonce"] --> E["AES-256-GCM Encrypt + Auth Tag"]
  A["AAD: convId | senderId | clientMsgId | version"] --> E
  K --> E
  P --> E
  E --> S["ECDSA P-256 Sign(AAD | Nonce | Ciphertext)"]
  S --> TX["HTTPS / WSS Transport"]
  TX --> PG["PostgreSQL EncryptedMessage / S3 Encrypted Blob"]
  PG --> RX["Recipient Device"]
  RX --> V["Verify ECDSA Signature & AAD"]
  V --> D["AES-256-GCM Decrypt -> Plaintext"]
```
