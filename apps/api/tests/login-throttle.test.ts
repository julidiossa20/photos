import { expect, it } from 'vitest';
import { createLoginThrottle } from '../src/modules/auth/login-throttle.js';

it('serializa la comprobación por cuenta y aumenta la espera después de errores', () => {
  let now = 0;
  const throttle = createLoginThrottle(() => now);
  const fail = () => {
    const attempt = throttle.begin('cuenta');
    attempt.fail();
    attempt.release();
  };
  const inFlight = throttle.begin('cuenta');
  expect(() => throttle.begin('cuenta')).toThrow();
  throttle.begin('otra cuenta').release();
  inFlight.release();
  fail();
  fail();
  fail();
  expect(() => throttle.begin('cuenta')).toThrow();
  now = 1000;
  fail();
  now = 2999;
  expect(() => throttle.begin('cuenta')).toThrow();
  now = 3000;
  throttle.begin('cuenta').clear();
  fail();
  throttle.begin('cuenta').release();
});
