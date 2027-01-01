import { expect, it } from 'vitest';
import { MachineClaimedError, MachineClaims } from './machine-claims';

const machine = { targetHostId: 'host', targetDeviceId: 'web' };
const other = { targetHostId: 'host', targetDeviceId: 'db' };

it('lets only one of several runs replace a machine, or start on it meanwhile', async () => {
  const claims = new MachineClaims();
  let finish = () => {};
  const busy = claims.during(
    [machine],
    { rootRunId: 'first', replaces: true },
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  const claim = (
    machines: (typeof machine)[],
    rootRunId: string | undefined,
    replaces: boolean,
  ) => claims.during(machines, { rootRunId, replaces }, async () => 'done');
  await expect(claim([other, machine], 'second', true)).rejects.toThrow(
    MachineClaimedError,
  );
  await expect(claim([machine], undefined, false)).rejects.toThrow(
    MachineClaimedError,
  );
  // What was refused holds nothing, and the clean-up of the first run may go on.
  await expect(claim([other], 'third', true)).resolves.toBe('done');
  await expect(claim([machine], 'first', false)).resolves.toBe('done');
  await expect(claim([machine], 'second', true)).rejects.toThrow();
  finish();
  await busy;
  await expect(claim([machine], 'second', true)).resolves.toBe('done');
});

it('lets runs that ask for the same machine at once leave it to the database', async () => {
  const claims = new MachineClaims();
  const start = () =>
    claims.during(
      [machine],
      { rootRunId: undefined, replaces: false },
      async () => 'stored',
    );
  await expect(Promise.all([start(), start()])).resolves.toHaveLength(2);
});
