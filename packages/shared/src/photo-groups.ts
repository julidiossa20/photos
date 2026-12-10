import { z } from 'zod';

export const photoGroupKinds = ['similar', 'burst', 'versions'] as const;
export const photoGroupKindSchema = z.enum(photoGroupKinds);
export const photoRepresentativeSchema = z.strictObject({
  representativeId: z.uuid(),
});
export const photoGroupInputSchema = photoRepresentativeSchema
  .extend({
    kind: photoGroupKindSchema,
    memberIds: z.array(z.uuid()).min(2).max(21),
  })
  .refine(
    ({ memberIds, representativeId }) =>
      new Set(memberIds).size === memberIds.length &&
      memberIds.includes(representativeId),
  );

export type PhotoGroupInput = z.infer<typeof photoGroupInputSchema>;
export type PhotoGroupKind = z.infer<typeof photoGroupKindSchema>;
export type PhotoReference = {
  id: string;
  title: string | null;
  originalName: string;
};
export type PhotoGroup = {
  id: string;
  kind: PhotoGroupKind;
  representativeId: string | null;
  members: PhotoReference[];
};
export type PhotoGroupPage = {
  items: PhotoGroup[];
  nextCursor: string | null;
};
export type PhotoMatches = {
  available: boolean;
  group: PhotoGroup | null;
  items: (PhotoReference & {
    possibleBurst: boolean;
    possibleVersion: boolean;
    grouped: boolean;
  })[];
};
