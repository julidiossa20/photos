import { formIssues } from '@photos/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { HttpError } from './errors.js';

/** Rejects invalid input with 400 INVALID_INPUT and the fields that failed. */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      400,
      'INVALID_INPUT',
      'Revisa los datos enviados.',
      formIssues(result.error.issues),
    );
  }
  return result.data;
}

const noFields = z.strictObject({});
export function validateRoute(req: Request) {
  parseInput(noFields, req.query);
  parseInput(noFields, req.params);
}
