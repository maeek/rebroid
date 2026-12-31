import { afterAll, beforeAll, onTestFinished, test } from 'vitest';

/**
 * Stands in for `node:test`. `libvirt-rpc` tests itself with it on every Node version that it supports; here its specs
 * run in the shared process instead.
 */
export { afterEach, beforeEach, describe } from 'vitest';
export { afterAll as after, beforeAll as before };

export const { mock } = process.getBuiltinModule('node:test');

export const it = (name: string, run: (context: object) => unknown) =>
  test(name, async () => {
    onTestFinished(() => mock.reset());
    await run({ after: onTestFinished, mock });
  });
