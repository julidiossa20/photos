import { expect, it } from 'vitest';
import { expiryStatus } from './ExpiryBadge';

it('clasifica el vencimiento con un aviso de 60 días', () => {
  const today = new Date(2026, 0, 10);
  expect(expiryStatus('2026-01-09', today)).toBe('expired');
  expect(expiryStatus('2026-01-10', today)).toBe('soon');
  expect(expiryStatus('2026-03-11', today)).toBe('soon');
  expect(expiryStatus('2026-03-12', today)).toBe('valid');
});
