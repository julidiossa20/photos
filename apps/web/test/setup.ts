import { afterEach, beforeEach, expect, vi } from 'vitest';

if (typeof document !== 'undefined') {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let diagnostics: string[];
  let restore: (() => void)[];
  beforeEach(() => {
    diagnostics = [];
    restore = (['error', 'warn'] as const).map((level) => {
      const original = console[level];
      const spy = vi
        .spyOn(console, level)
        .mockImplementation((...values: unknown[]) => {
          const message = values.map(String).join(' ');
          if (
            /\bact\(|same key|unique ["']key|invalid nesting|in HTML,|React does not recognize|controlled input/i.test(
              message,
            )
          )
            diagnostics.push(message);
          original(...values);
        });
      return () => spy.mockRestore();
    });
  });
  afterEach(() => {
    for (const reset of restore) reset();
    expect(diagnostics).toEqual([]);
  });
}
