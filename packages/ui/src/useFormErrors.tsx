import { useCallback, useId, useLayoutEffect, useState } from 'react';
import { type FieldIssue, FormErrorSummary } from './FormField';
import styles from './FormField.module.css';
import { revealField } from './formFeedback';

export type InputIssue = {
  path: readonly (string | number)[];
  message: string;
};

/** Field issues of a 400 INVALID_INPUT response; empty for any other error. */
export function inputIssues(error: unknown): readonly InputIssue[] {
  if (!error || typeof error !== 'object') return [];
  const { status, issues } = error as { status?: unknown; issues?: unknown };
  return status === 400 && Array.isArray(issues) ? issues : [];
}

/** Alert text for a 400 INVALID_INPUT: what to correct, never "Revisa los datos". */
export function inputErrorMessage(error: unknown) {
  const messages = inputIssues(error).map(({ message }) => message);
  return messages.length ? correctionText(messages) : undefined;
}

function correctionText(messages: readonly string[]) {
  return messages.length === 1
    ? `Corrige este dato: ${messages[0]}`
    : `Corrige ${messages.length} datos. Primero: ${messages[0]}`;
}

type Mark = FieldIssue & {
  form: HTMLFormElement;
  control: HTMLElement;
  anchor: Element;
};

function controlFor(form: HTMLFormElement, path: InputIssue['path']) {
  const names = [
    path.join('.'),
    String(path.findLast((part) => typeof part === 'string')),
    String(path[0]),
  ];
  for (const name of names) {
    const item = form.elements.namedItem(name);
    const control =
      item instanceof RadioNodeList ? (item[0] as HTMLElement) : item;
    if (
      control instanceof HTMLElement &&
      !control.hidden &&
      control.getAttribute('type') !== 'hidden'
    )
      return { name, control };
  }
}

function labelOf(control: HTMLElement, name: string) {
  const label =
    control instanceof HTMLInputElement ||
    control instanceof HTMLSelectElement ||
    control instanceof HTMLTextAreaElement
      ? control.labels?.[0]
      : null;
  const group = control.closest('fieldset')?.querySelector('legend');
  const source =
    control.getAttribute('type') === 'radio' ? group : (label ?? group);
  if (source) {
    const copy = source.cloneNode(true) as HTMLElement;
    for (const inner of copy.querySelectorAll(
      'input, select, textarea, button, small',
    ))
      inner.remove();
    const text = copy.textContent?.replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return control.getAttribute('aria-label') ?? name;
}

/**
 * Shows the server's field issues next to the matching controls of a form:
 * the message goes below the control (aria-invalid + aria-describedby), the
 * first control receives focus and, with two or more issues, `summary` lists
 * them with links. The values typed in the form are never reset.
 */
export function useFormErrors() {
  const prefix = useId();
  const [marks, setMarks] = useState<Mark[]>([]);

  /**
   * Marks each issue on its control and returns the text the form's general
   * alert still needs: '' when every issue sits on a control, or the issues
   * whose control is missing.
   */
  const showIssues = useCallback(
    (form: HTMLFormElement | null, issues: readonly InputIssue[]) => {
      const placed: Mark[] = [];
      const missing: string[] = [];
      for (const { path, message } of issues) {
        const found = form ? controlFor(form, path) : undefined;
        if (!form || !found) missing.push(message);
        else if (!placed.some(({ field }) => field === found.name))
          placed.push({
            form,
            field: found.name,
            label: labelOf(found.control, found.name),
            message,
            control: found.control,
            anchor:
              found.control.getAttribute('type') === 'radio'
                ? (found.control.closest('fieldset') ?? found.control)
                : (found.control.closest('label') ?? found.control),
          });
      }
      setMarks(placed);
      return missing.length ? correctionText(missing) : '';
    },
    [],
  );

  /** Same as showIssues for a 400 INVALID_INPUT; undefined for other errors. */
  const show = useCallback(
    (form: HTMLFormElement | null, error: unknown) => {
      const issues = inputIssues(error);
      if (issues.length) return showIssues(form, issues);
      setMarks([]);
      return undefined;
    },
    [showIssues],
  );

  const clear = useCallback(() => setMarks([]), []);

  useLayoutEffect(() => {
    const undo = marks.map(({ control, anchor, message }, index) => {
      const note = document.createElement('small');
      note.id = `${prefix}-error-${index}`;
      note.className = styles.error ?? '';
      note.textContent = message;
      anchor.after(note);
      const invalid = control.getAttribute('aria-invalid');
      const describedBy = control.getAttribute('aria-describedby');
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute(
        'aria-describedby',
        [describedBy, note.id].filter(Boolean).join(' '),
      );
      return () => {
        note.remove();
        if (invalid === null) control.removeAttribute('aria-invalid');
        else control.setAttribute('aria-invalid', invalid);
        if (describedBy === null) control.removeAttribute('aria-describedby');
        else control.setAttribute('aria-describedby', describedBy);
      };
    });
    const first = marks[0];
    if (first) revealField(first.form, first.field);
    return () => {
      for (const restore of undo) restore();
    };
  }, [marks, prefix]);

  const summary =
    marks.length > 1 ? (
      <FormErrorSummary
        issues={marks}
        focus={false}
        onSelect={({ form, field }) => revealField(form, field)}
      />
    ) : null;

  return {
    show,
    showIssues,
    clear,
    summary,
    fieldErrors: Object.fromEntries(
      marks.map(({ field, message }) => [field, message]),
    ) as Record<string, string>,
  };
}
