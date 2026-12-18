import { expect, it } from 'vitest';
import { failedLoginDelay } from '../src/modules/auth/login-throttle.js';

it('aumenta la espera al tercer fallo y limita la pausa a cinco minutos', () => {
  expect([1, 2, 3, 4, 5, 6, 12, 16].map(failedLoginDelay)).toEqual([
    0, 0, 1, 2, 4, 8, 300, 300,
  ]);
});
