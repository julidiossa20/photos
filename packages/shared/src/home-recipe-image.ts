import { z } from 'zod';

export const recipeImageMaxBytes = 256 * 1024;
export const recipeImageSchema = z
  .base64()
  .max(4 * Math.ceil(recipeImageMaxBytes / 3))
  .refine((value) => {
    const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
    return (
      value.startsWith('/9j/') &&
      (value.length * 3) / 4 - padding <= recipeImageMaxBytes
    );
  });
