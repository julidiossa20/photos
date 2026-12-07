import type { PartialCapture } from '@photos/shared';

const language = 'es';
const month = new Intl.DateTimeFormat(language, {
  year: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const day = new Intl.DateTimeFormat(language, {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

export function formatPartialCapture(capture: PartialCapture) {
  if (capture.precision === 'year') return capture.value;
  const calendar =
    capture.precision === 'month' ? `${capture.value}-01` : capture.value;
  return (capture.precision === 'month' ? month : day).format(
    new Date(`${calendar}T00:00:00Z`),
  );
}
