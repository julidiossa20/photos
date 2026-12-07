import { z } from 'zod';

export const reviewStates = ['pending', 'reviewed', 'deferred'] as const;
export const organizationNeeds = [
  'album',
  'capture',
  'tags',
  'location',
] as const;
export type ReviewState = (typeof reviewStates)[number];
export type OrganizationNeed = (typeof organizationNeeds)[number];
export const reviewLimit = 100;
export const reviewUpdateSchema = z
  .strictObject({
    state: z.enum(reviewStates),
    undo: z.literal(true).optional(),
    targets: z
      .array(
        z.strictObject({
          id: z.uuid(),
          revision: z.number().int().nonnegative(),
        }),
      )
      .min(1)
      .max(reviewLimit)
      .refine(
        (items) => new Set(items.map(({ id }) => id)).size === items.length,
      ),
  })
  .refine(({ undo, targets }) => !undo || targets.length === 1);
export type ReviewUpdate = z.infer<typeof reviewUpdateSchema>;
export type MediaReview = {
  state: ReviewState;
  revision: number;
  reviewedAt: string | null;
};
export type ReviewResult = {
  items: {
    id: string;
    status: 'applied' | 'unchanged' | 'conflict' | 'unavailable';
  }[];
};
export type ReviewSummary = {
  states: Record<ReviewState, number>;
  needs: Record<OrganizationNeed, number>;
};
