import {
  mediaMetadataSchema,
  mediaSearchSchema,
  photoGroupKinds,
  placeLabelSchema,
  reviewStates,
} from '@photos/shared';
import { z } from 'zod';
import { hash } from './portable-files.js';

const uuid = z.uuid();
const date = z.iso.datetime();
const document = z.record(z.string(), z.unknown());
const revision = z.number().int().nonnegative();
const name = z.string().min(1).max(120);
const dates = { created_at: date.optional(), updated_at: date.optional() };

export const portableRow = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('media'),
    id: uuid,
    sha256: hash,
    metadata: mediaMetadataSchema,
    sort_at: date,
    favorite: z.boolean(),
    trashed_at: date.nullable(),
    mime: mediaMetadataSchema.shape.mime,
    size_bytes: z
      .string()
      .regex(/^[1-9]\d*$/)
      .refine((value) => Number.isSafeInteger(Number(value))),
    metadata_revision: revision.optional(),
    review_state: z.enum(reviewStates).optional(),
    review_revision: revision.optional(),
    reviewed_at: date.nullable().optional(),
    geocode: placeLabelSchema.nullish(),
  }),
  z.object({
    kind: z.literal('folder'),
    id: uuid,
    parent_id: uuid.nullable(),
    name,
    description: z.string().nullable(),
    ...dates,
  }),
  z.object({
    kind: z.literal('album'),
    id: uuid,
    name,
    description: z.string().nullable(),
    cover_id: uuid.nullable(),
    folder_id: uuid.nullable().optional(),
    rules: mediaSearchSchema.nullable().optional(),
    ...dates,
  }),
  z.object({ kind: z.literal('membership'), album_id: uuid, media_id: uuid }),
  z.object({
    kind: z.literal('folder_membership'),
    folder_id: uuid,
    media_id: uuid,
  }),
  z.object({
    kind: z.literal('tag'),
    id: uuid,
    name: z.string().min(1).max(80),
    normalized_name: z.string().min(1),
    revision,
    ...dates,
  }),
  z.object({ kind: z.literal('tag_membership'), tag_id: uuid, media_id: uuid }),
  z.object({
    kind: z.literal('history'),
    id: uuid,
    media_id: uuid,
    actor_id: uuid,
    operation_id: uuid.nullable(),
    changes: document,
    changed_at: date,
  }),
  z.object({
    kind: z.literal('photo_group'),
    id: uuid,
    group_kind: z.enum(photoGroupKinds),
    representative_id: uuid.nullable(),
  }),
  z.object({
    kind: z.literal('photo_group_member'),
    group_id: uuid,
    media_id: uuid,
  }),
  z.object({
    kind: z.literal('source'),
    id: uuid,
    media_id: uuid,
    source_key: z.string().min(1).max(1024),
    metadata: mediaMetadataSchema,
    private_tags: document,
  }),
  z.object({
    kind: z.literal('import'),
    id: uuid,
    fingerprint: hash.nullable(),
    status: z.enum(['running', 'cancelled', 'finished', 'failed']),
    summary: document,
    updated_at: date,
  }),
  z.object({
    kind: z.literal('entry'),
    job_id: uuid,
    part: z.number().int().nonnegative(),
    source_path: z.string(),
    media_id: uuid.nullable(),
    sidecar_key: z.string().nullable(),
    status: z.enum(['pending', 'finished', 'failed']),
    entry_kind: z.string().optional(),
    result: z.string().optional(),
    error_code: z.string().nullable().optional(),
  }),
]);
