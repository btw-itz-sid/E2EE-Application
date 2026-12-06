import { z } from 'zod';

export const APP_NAME = 'CipherChat';
export const APP_TAGLINE = 'Private by design. Secure by default.';
export const ENCRYPTION_VERSION = 'AES-256-GCM-v1';
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB encrypted attachment ceiling

export const PublicEcJwkSchema = z
  .object({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string().min(10),
    y: z.string().min(10),
  })
  .strict();

export const RegisterSchema = z.object({
  email: z.string().trim().email().max(120),
  username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Username may contain letters, numbers, _, ., -'),
  displayName: z.string().trim().min(1).max(50),
  password: z.string().min(8).max(128),
  deviceName: z.string().trim().min(1).max(60).default('Web Browser'),
  deviceFingerprint: z.string().trim().min(8).max(128),
  ecdhPublicJwk: PublicEcJwkSchema,
  ecdsaPublicJwk: PublicEcJwkSchema,
});

export const LoginSchema = z.object({
  identifier: z.string().trim().min(3).max(120),
  password: z.string().min(1).max(128),
  deviceName: z.string().trim().min(1).max(60).default('Web Browser'),
  deviceFingerprint: z.string().trim().min(8).max(128),
  totpCode: z.string().trim().regex(/^\d{6}$/).optional(),
  ecdhPublicJwk: PublicEcJwkSchema.optional(),
  ecdsaPublicJwk: PublicEcJwkSchema.optional(),
});

export const VerifyEmailSchema = z.object({
  token: z.string().min(16).max(256),
});

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

export const ResetPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});

export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(50).optional(),
  bio: z.string().trim().max(160).optional(),
  statusText: z.string().trim().max(60).optional(),
  avatarUrl: z.string().trim().max(512).nullable().optional(),
});

export const UpdatePrivacySchema = z.object({
  lastSeenVisibility: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
  readReceiptsEnabled: z.boolean().optional(),
  typingIndicatorsEnabled: z.boolean().optional(),
});

export const CreateDirectConversationSchema = z.object({
  peerId: z.string().uuid(),
});

export const GroupKeyEnvelopeInputSchema = z.object({
  recipientUserId: z.string().uuid(),
  recipientDeviceId: z.string().uuid().optional(),
  senderPublicKeyId: z.string().uuid(),
  wrappedKeyCiphertext: z.string().min(8),
  nonce: z.string().min(8),
  aad: z.string().min(4),
});

export const CreateGroupSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200).optional(),
  memberIds: z.array(z.string().uuid()).min(1).max(50),
  keyEnvelopes: z.array(GroupKeyEnvelopeInputSchema).min(1),
});

export const UpdateGroupMembersSchema = z.object({
  addUserIds: z.array(z.string().uuid()).default([]),
  removeUserIds: z.array(z.string().uuid()).default([]),
  newKeyEpoch: z.number().int().positive(),
  keyEnvelopes: z.array(GroupKeyEnvelopeInputSchema).min(1),
});

export const SendEncryptedMessageSchema = z.object({
  conversationId: z.string().uuid(),
  clientMessageId: z.string().min(8).max(100),
  senderPublicKeyId: z.string().uuid(),
  messageType: z.enum(['TEXT', 'ATTACHMENT', 'REPLY', 'SYSTEM']).default('TEXT'),
  ciphertext: z.string().min(4),
  nonce: z.string().min(8).max(128),
  signature: z.string().min(8).optional(),
  aad: z.string().min(4).max(512),
  encryptionVersion: z.string().default(ENCRYPTION_VERSION),
  groupKeyEpoch: z.number().int().positive().optional(),
  replyToMessageId: z.string().uuid().optional(),
  attachmentId: z.string().uuid().optional(),
});

export const EditEncryptedMessageSchema = z.object({
  ciphertext: z.string().min(4),
  nonce: z.string().min(8).max(128),
  signature: z.string().min(8).optional(),
  aad: z.string().min(4).max(512),
});

export const EncryptedReactionSchema = z.object({
  encryptedTag: z.string().min(4),
  nonce: z.string().min(8).max(128),
  aad: z.string().min(4).max(512),
});

export const CreateAbuseReportSchema = z.object({
  reportedUserId: z.string().uuid(),
  conversationId: z.string().uuid().optional(),
  messageId: z.string().uuid().optional(),
  reason: z.string().trim().min(5).max(500),
  disclosedPlaintext: z.string().trim().max(2000).optional(),
});

export const AdminUserActionSchema = z.object({
  isSuspended: z.boolean().optional(),
  role: z.enum(['USER', 'ADMIN']).optional(),
});

export const AdminReportUpdateSchema = z.object({
  status: z.enum(['OPEN', 'REVIEWED', 'RESOLVED', 'DISMISSED']),
  adminNote: z.string().trim().max(500).optional(),
});

export interface PublicKeyDTO {
  id: string;
  userId: string;
  deviceId: string;
  ecdhPublicJwk: z.infer<typeof PublicEcJwkSchema>;
  ecdsaPublicJwk: z.infer<typeof PublicEcJwkSchema>;
  fingerprint: string;
  keyVersion: number;
  isActive: boolean;
  createdAt: string;
}

export interface UserSummaryDTO {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  statusText: string;
  avatarUrl: string | null;
  role: 'USER' | 'ADMIN';
  online?: boolean;
  lastSeenAt?: string | null;
  activePublicKey?: PublicKeyDTO | null;
}

export interface EncryptedAttachmentPayloadMeta {
  attachmentId: string;
  fileKeyBase64: string;
  fileNonceBase64: string;
  originalName: string;
  mimeType: string;
  originalSize: number;
}

export interface DecryptedMessageEnvelope {
  v: 1;
  text: string;
  attachment?: EncryptedAttachmentPayloadMeta | null;
  replyPreview?: string | null;
}
