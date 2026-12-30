import { z } from 'zod';

export const presentationSchema = z
  .strictObject({
    id: z.uuid(),
    normal: z.boolean(),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(400),
    enabled: z.boolean(),
    schedule: z.enum(['now', 'once', 'annual']),
    start: z.iso
      .datetime({ local: true })
      .refine((value) => value.length === 16),
    end: z.iso.datetime({ local: true }).refine((value) => value.length === 16),
    zone: z
      .string()
      .max(80)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat('es', { timeZone: zone });
          return true;
        } catch {
          return false;
        }
      }),
    priority: z.number().int().min(0).max(100),
    autoplay: z.boolean().optional(),
    seconds: z.number().int().min(2).max(120),
    transition: z.enum(['fade', 'none']),
    count: z.number().int().min(1).max(100),
    order: z.enum(['recent', 'oldest', 'random']),
    criterion: z.enum([
      'all',
      'month',
      'anniversary',
      'today',
      'years',
      'year',
      'range',
      'album',
      'folder',
      'favorites',
      'random',
    ]),
    year: z.number().int().min(1).max(9999),
    from: z.iso.date(),
    to: z.iso.date(),
    collection: z.uuid().nullable(),
    approved: z
      .array(z.uuid())
      .max(200)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .refine((p) => p.normal || !p.enabled || p.approved.length > 0)
  .refine((p) => p.normal || p.schedule === 'now' || p.start < p.end)
  .refine(
    (p) =>
      p.normal ||
      p.schedule !== 'annual' ||
      p.start.slice(5) !== p.end.slice(5),
  )
  .refine((p) => p.criterion !== 'range' || p.from <= p.to)
  .refine(
    (p) => !['folder', 'album'].includes(p.criterion) || p.collection !== null,
  )
  .refine((p) => !p.normal || !p.approved.length);
export type Presentation = z.infer<typeof presentationSchema>;
export type Playback = {
  ids: string[];
  captures?: Record<string, string>;
  name?: string;
  autoplay?: boolean | undefined;
  seconds?: number;
  special?: string;
  transition?: Presentation['transition'];
  expires?: number;
};
