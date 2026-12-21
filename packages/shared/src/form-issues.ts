import type { z } from 'zod';

export type FormIssue = { path: (string | number)[]; message: string };

export function formIssues(issues: readonly z.core.$ZodIssue[]): FormIssue[] {
  return issues
    .flatMap((issue) => {
      const path = issue.path.filter(
        (part): part is string | number =>
          typeof part === 'number' ||
          (typeof part === 'string' && /^[a-zA-Z_][\w-]{0,59}$/.test(part)),
      );
      if (!path.length || path.length !== issue.path.length) return [];
      const message =
        issue.code === 'too_big'
          ? `El máximo permitido es ${issue.maximum}.`
          : issue.code === 'too_small'
            ? issue.minimum === 1 && issue.origin === 'string'
              ? 'Completa este campo.'
              : `El mínimo permitido es ${issue.minimum}.`
            : issue.code === 'invalid_type'
              ? 'Completa el campo con un valor válido.'
              : 'Revisa el formato o elige un valor permitido.';
      return [{ path, message }];
    })
    .slice(0, 40);
}
