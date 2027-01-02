import type { z } from 'zod';

export type FormIssue = { path: (string | number)[]; message: string };

const formats: Record<string, string> = {
  email: 'Escribe un correo electrónico válido.',
  url: 'Escribe una dirección web válida.',
  uuid: 'Elige un elemento de la lista.',
  date: 'Escribe una fecha válida.',
  datetime: 'Escribe una fecha y hora válidas.',
  time: 'Escribe una hora válida.',
};

function issueMessage(issue: z.core.$ZodIssue) {
  switch (issue.code) {
    case 'too_big':
      return issue.origin === 'string'
        ? `Escribe como máximo ${issue.maximum} caracteres.`
        : issue.origin === 'array' || issue.origin === 'set'
          ? `Elige como máximo ${issue.maximum} elementos.`
          : `El máximo permitido es ${issue.maximum}.`;
    case 'too_small':
      if (issue.origin === 'string')
        return issue.minimum === 1
          ? 'Completa este campo.'
          : `Escribe al menos ${issue.minimum} caracteres.`;
      return issue.origin === 'array' || issue.origin === 'set'
        ? `Elige al menos ${issue.minimum} ${issue.minimum === 1 ? 'elemento' : 'elementos'}.`
        : `El mínimo permitido es ${issue.minimum}.`;
    case 'invalid_type':
      return 'Completa el campo con un valor válido.';
    case 'invalid_value':
      return 'Elige una de las opciones disponibles.';
    case 'invalid_format':
      return formats[issue.format] ?? 'Revisa el formato de este campo.';
    case 'not_multiple_of':
      return `Usa un múltiplo de ${issue.divisor}.`;
    case 'custom':
      // Schemas attach Spanish messages to their refinements; Zod's default is English.
      return issue.message && issue.message !== 'Invalid input'
        ? issue.message
        : 'Revisa el valor de este campo.';
    default:
      return 'Revisa el formato o elige un valor permitido.';
  }
}

export function formIssues(issues: readonly z.core.$ZodIssue[]): FormIssue[] {
  return issues
    .flatMap((issue) => {
      const path = issue.path.filter(
        (part): part is string | number =>
          typeof part === 'number' ||
          (typeof part === 'string' && /^[a-zA-Z_][\w-]{0,59}$/.test(part)),
      );
      if (!path.length || path.length !== issue.path.length) return [];
      return [{ path, message: issueMessage(issue) }];
    })
    .slice(0, 40);
}
