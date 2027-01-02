import { z } from 'zod';

export const uploadTargets = ['media', 'document'] as const;
export type UploadTarget = (typeof uploadTargets)[number];
export const uploadChunkBytes = 8 * 1024 * 1024;

export const uploadSessionInputSchema = z.strictObject({
  target: z.enum(uploadTargets),
  clientUploadId: z.uuid(),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((name) => !/[\\/]/.test(name) && !name.includes('\0')),
  mimeType: z.string().trim().min(1).max(160),
  size: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  lastModified: z.iso.datetime({ offset: true }).optional(),
  sha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .transform((value) => value.toLowerCase())
    .optional(),
});
export type UploadSessionInput = z.input<typeof uploadSessionInputSchema>;

export type UploadResult = {
  target: UploadTarget;
  id?: string;
  pending?: boolean;
  reused?: boolean;
  snapshotPending?: boolean;
  existing?: boolean;
  duplicate?: boolean;
  rejected?: boolean;
  processing?: 'pending' | 'running' | 'ready' | 'failed' | 'review';
};

export type UploadSession = {
  id: string;
  offset: number;
  size: number;
  chunkSize: number;
  status: 'open' | 'processing' | 'completed' | 'failed' | 'cancelled';
  expiresAt: string;
  result?: UploadResult;
};

export type UploadCompletion = {
  status: 'completed' | 'processing';
  duplicate?: boolean;
  rejected?: boolean;
  result?: UploadResult;
};
