import { z } from 'zod';

/** Derivatives that players read through a short-lived signed link. */
export const mediaStreamKinds = ['video'] as const;
export type MediaStreamKind = (typeof mediaStreamKinds)[number];
export const mediaStreamLinkTtlSeconds = 600;

export const mediaStreamLinkSchema = z.strictObject({
  /** Relative to the API prefix; the token travels in the query string. */
  path: z
    .string()
    .max(1024)
    .regex(
      /^\/(?:(?:family\/)?media\/[0-9a-f-]{36}\/derivatives|family\/(?:my-)?(?:contributions|removals)\/[0-9a-f-]{36}\/preview)\/video\/stream\?token=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
    ),
  expiresAt: z.iso.datetime(),
});
export type MediaStreamLink = z.infer<typeof mediaStreamLinkSchema>;
