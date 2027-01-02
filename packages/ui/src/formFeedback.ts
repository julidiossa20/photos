export function revealField(form: HTMLFormElement, name: string) {
  const item = form.elements.namedItem(name);
  const control = item instanceof RadioNodeList ? item[0] : item;
  if (!(control instanceof HTMLElement)) return false;
  for (
    let section = control.closest('details');
    section;
    section = section.parentElement?.closest('details') ?? null
  )
    section.open = true;
  // Centre the control so sticky headers and action bars do not cover it.
  control.focus({ preventScroll: true });
  control.scrollIntoView?.({ block: 'center' });
  return true;
}

export class FieldError extends Error {
  constructor(
    public field: string,
    message: string,
  ) {
    super(message);
  }
}

export function showFieldErrors(
  form: HTMLFormElement,
  issues: readonly { path: readonly (string | number)[]; message: string }[],
) {
  const fields = Object.fromEntries(
    issues.flatMap(({ path, message }) =>
      typeof path[0] === 'string' ? [[path[0], message]] : [],
    ),
  );
  Object.keys(fields).some((name) => revealField(form, name));
  return fields;
}
