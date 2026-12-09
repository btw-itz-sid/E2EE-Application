CREATE TABLE IF NOT EXISTS "EncryptedBlob" (
    "key" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EncryptedBlob_pkey" PRIMARY KEY ("key")
);
