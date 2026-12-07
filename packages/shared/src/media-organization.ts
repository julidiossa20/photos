import { z } from 'zod';

export const captureYearSchema = z.string().regex(/^(?!0000)\d{4}$/);
export const captureMonthSchema = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);
export const captureDaySchema = z.iso
  .date()
  .refine((date) => !date.startsWith('0000'));

export const partialCaptureSchema = z.discriminatedUnion('precision', [
  z.strictObject({ precision: z.literal('year'), value: captureYearSchema }),
  z.strictObject({ precision: z.literal('month'), value: captureMonthSchema }),
  z.strictObject({ precision: z.literal('day'), value: captureDaySchema }),
]);
const restoreCaptureSchema = z.strictObject({
  precision: z.literal('original'),
});
export type PartialCapture = z.infer<typeof partialCaptureSchema>;

export const mediaTagInputSchema = z.strictObject({
  name: z
    .string()
    .refine((name) => !/\p{Cc}/u.test(name))
    .transform((name) => name.normalize('NFC').trim().replace(/\s+/gu, ' '))
    .pipe(z.string().min(1).max(80)),
});
export const metadataRevisionSchema = z.number().int().nonnegative();
const tagSelection = z
  .array(z.strictObject({ id: z.uuid(), revision: metadataRevisionSchema }))
  .max(50)
  .refine(
    (selection) =>
      new Set(selection.map(({ id }) => id)).size === selection.length,
  );
export const mediaTagChangeSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('add'),
    selection: tagSelection.min(1),
  }),
  z.strictObject({
    action: z.literal('remove'),
    selection: tagSelection.min(1),
  }),
  z.strictObject({ action: z.literal('replace'), selection: tagSelection }),
]);
export type MediaTagChange = z.infer<typeof mediaTagChangeSchema>;
export type MediaTag = {
  id: string;
  name: string;
  count: number;
  revision: number;
};
export type MediaTagPage = { items: MediaTag[]; nextOffset: number | null };
export const tagRemovalSchema = z.strictObject({
  confirmation: z.string().regex(/^[a-f0-9]{64}$/),
});
export type TagRemovalPreview = {
  name: string;
  count: number;
  confirmation: string;
};

export const metadataFields = {
  title: z.string().trim().min(1).max(255).nullable().optional(),
  description: z.string().trim().min(1).max(2048).nullable().optional(),
  captureDate: z
    .union([partialCaptureSchema, restoreCaptureSchema])
    .nullable()
    .optional(),
  location: z
    .strictObject({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      altitude: z.number().nullable(),
    })
    .nullable()
    .optional(),
  tags: mediaTagChangeSchema.optional(),
};
export const metadataPatchSchema = z
  .strictObject(metadataFields)
  .refine((value) => Object.keys(value).length > 0);
export type MetadataPatch = z.infer<typeof metadataPatchSchema>;

export const metadataSelectionLimit = 500;
export const metadataBatchLimit = 100;
export const metadataReviewSchema = z.strictObject({
  ids: z
    .array(z.uuid())
    .min(1)
    .max(metadataBatchLimit)
    .refine((ids) => new Set(ids).size === ids.length),
});
export const metadataBatchSchema = z.strictObject({
  operationId: z.uuid(),
  targets: z
    .array(
      z.strictObject({
        id: z.uuid(),
        revision: metadataRevisionSchema,
      }),
    )
    .min(1)
    .max(metadataBatchLimit)
    .refine(
      (targets) => new Set(targets.map(({ id }) => id)).size === targets.length,
    ),
  changes: metadataPatchSchema,
});
export type MetadataBatch = z.infer<typeof metadataBatchSchema>;
export type MetadataReview = {
  operationId: string;
  targets: MetadataBatch['targets'];
  unavailable: string[];
};
export type MetadataBatchResult = {
  items: {
    id: string;
    status:
      | 'applied'
      | 'unchanged'
      | 'conflict'
      | 'unavailable'
      | 'no_source'
      | 'tag_limit'
      | 'tag_changed'
      | 'tag_unavailable';
  }[];
};
export type MetadataHistory = {
  items: {
    id: string;
    fields: string[];
    changedAt: string;
    mode: 'individual' | 'batch';
  }[];
};
export type MediaOrganization = {
  tags: Pick<MediaTag, 'id' | 'name'>[];
  history: MetadataHistory['items'];
};
