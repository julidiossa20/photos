import { HttpError } from '../../common/errors.js';

const retention = 15 * 60_000;
const maxTracked = 10_000;

type Attempts = {
  failures: number;
  allowedAt: number;
  expiresAt: number;
  verifying: boolean;
};

function limited() {
  return new HttpError(
    429,
    'RATE_LIMITED',
    'Espera antes de volver a intentarlo.',
  );
}

export function createLoginThrottle(now = Date.now) {
  const identities = new Map<string, Attempts>();
  let cleanAt = 0;
  return {
    begin(key: string) {
      const current = now();
      if (current >= cleanAt) {
        for (const [identity, entry] of identities)
          if (!entry.verifying && entry.expiresAt <= current)
            identities.delete(identity);
        cleanAt = current + 60_000;
      }
      const previous = identities.get(key);
      if (previous?.verifying || (previous && previous.allowedAt > current))
        throw limited();
      if (!previous && identities.size >= maxTracked) throw limited();
      const entry =
        previous && previous.expiresAt > current
          ? previous
          : {
              failures: 0,
              allowedAt: 0,
              expiresAt: current + retention,
              verifying: false,
            };
      entry.verifying = true;
      identities.set(key, entry);
      return {
        fail() {
          entry.failures += 1;
          const delay =
            entry.failures < 3
              ? 0
              : Math.min(300_000, 1000 * 2 ** (entry.failures - 3));
          entry.allowedAt = now() + delay;
          entry.expiresAt = now() + retention;
        },
        clear() {
          identities.delete(key);
        },
        release() {
          entry.verifying = false;
        },
      };
    },
  };
}
