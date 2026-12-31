import { afterAll, afterEach, vi } from 'vitest';

/** After every test, so that no spec has to: files share a process, and what one leaves reaches the next. */
afterEach(() => {
  // Before the clock: a spy on a faked timer would put the fake back.
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// Files share a process: hand the next one the environment and the globals this one got.
const environment = { ...process.env };
const globals = Object.getOwnPropertyDescriptors(globalThis);
afterAll(() => {
  // In place, because Vitest holds on to this object to undo `vi.stubEnv`.
  for (const name of Object.keys(process.env)) if (!(name in environment)) delete process.env[name];
  Object.assign(process.env, environment);

  // Not the ones a file added: TypeORM keeps its entities in one.
  for (const [name, before] of Object.entries(globals)) {
    const now = Object.getOwnPropertyDescriptor(globalThis, name);
    if (before.configurable && (before.value !== now?.value || before.get !== now?.get))
      Object.defineProperty(globalThis, name, before);
  }
});
