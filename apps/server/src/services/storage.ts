import fs from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { AppConfig } from '../config/env.js';
import type { PrismaClient } from '@prisma/client';

export interface BlobStorageService {
  mode: 's3' | 'local' | 'postgres';
  putEncryptedBlob(key: string, data: Buffer): Promise<void>;
  getEncryptedBlob(key: string): Promise<Buffer>;
  getTotalBytes(): Promise<number>;
}

export function createBlobStorage(config: AppConfig, prisma?: PrismaClient): BlobStorageService {
  if (config.BLOB_STORAGE_DRIVER === 'postgres') {
    if (!prisma) throw new Error('PostgreSQL blob storage needs a database client');
    return {
      mode: 'postgres',
      async putEncryptedBlob(key, data) {
        await prisma.encryptedBlob.upsert({
          where: { key },
          create: { key, data: new Uint8Array(data), size: data.length },
          update: { data: new Uint8Array(data), size: data.length },
        });
      },
      async getEncryptedBlob(key) {
        const blob = await prisma.encryptedBlob.findUniqueOrThrow({ where: { key } });
        return Buffer.from(blob.data);
      },
      async getTotalBytes() {
        const result = await prisma.encryptedBlob.aggregate({ _sum: { size: true } });
        return result._sum.size ?? 0;
      },
    };
  }
  if (config.S3_ENDPOINT && config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY) {
    const client = new S3Client({
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      },
    });

    return {
      mode: 's3',
      async putEncryptedBlob(key: string, data: Buffer) {
        await client.send(
          new PutObjectCommand({
            Bucket: config.S3_BUCKET,
            Key: key,
            Body: data,
            ContentType: 'application/octet-stream',
          })
        );
      },
      async getEncryptedBlob(key: string) {
        const out = await client.send(
          new GetObjectCommand({
            Bucket: config.S3_BUCKET,
            Key: key,
          })
        );
        const bytes = await out.Body?.transformToByteArray();
        if (!bytes) throw new Error('Empty blob from S3');
        return Buffer.from(bytes);
      },
      async getTotalBytes() {
        return 0;
      },
    };
  }

  return {
    mode: 'local',
    async putEncryptedBlob(key: string, data: Buffer) {
      const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '_');
      const fullPath = path.join(config.BLOB_STORAGE_DIR, safeKey);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, data);
    },
    async getEncryptedBlob(key: string) {
      const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '_');
      const fullPath = path.join(config.BLOB_STORAGE_DIR, safeKey);
      return fs.readFile(fullPath);
    },
    async getTotalBytes() {
      try {
        const files = await fs.readdir(config.BLOB_STORAGE_DIR);
        let total = 0;
        for (const f of files) {
          const stat = await fs.stat(path.join(config.BLOB_STORAGE_DIR, f));
          total += stat.size;
        }
        return total;
      } catch {
        return 0;
      }
    },
  };
}
