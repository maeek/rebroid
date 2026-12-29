import { commandRegistry } from '../testing/command-registry';

const registry = commandRegistry();

describe('machine commands', () => {
  it('declare what they use of a machine', () => {
    expect(
      Object.fromEntries(
        registry
          .listCommands()
          .filter(({ uses }) => uses.startsWith('machine.'))
          .map(({ uses, needs }) => [uses, needs]),
      ),
    ).toEqual({
      'machine.start': ['start'],
      'machine.shutdown': ['stop'],
      'machine.forceOff': ['stop'],
      'machine.restart': ['restart'],
      'machine.pause': ['pause'],
      'machine.resume': ['resume'],
      'machine.reset': ['reset'],
      'machine.readState': ['state'],
      'machine.waitForState': ['state'],
      'machine.createSnapshot': ['snapshots'],
      'machine.revertSnapshot': ['snapshots'],
      'machine.deleteSnapshot': ['snapshots'],
    });
  });

  it.each(['', '-first', 'before update', '../base', 'n'.repeat(65)])(
    'refuses the snapshot name "%s", as the machine page does',
    (name) => {
      for (const uses of [
        'machine.createSnapshot',
        'machine.revertSnapshot',
        'machine.deleteSnapshot',
      ])
        expect(() => registry.normalizeInput(uses, { name })).toThrow();
    },
  );

  it('waits for a running machine for five minutes unless the step says otherwise', () => {
    expect(registry.normalizeInput('machine.waitForState', {})).toEqual({
      state: 'running',
      timeoutMs: 300_000,
    });
  });

  it.each([{ state: 'paused' }, { timeoutMs: 1 }, { timeoutMs: 7_200_000 }])(
    'refuses to wait with %j',
    (input) => {
      expect(() =>
        registry.normalizeInput('machine.waitForState', input),
      ).toThrow();
    },
  );
});

it('lets the steps that touch no machine run anywhere, and leaves a removed one to managed devices', () => {
  const everywhere = registry
    .listCommands()
    .filter(({ needs }) => needs.length === 0)
    .map(({ uses }) => uses)
    .sort();
  expect(everywhere).toEqual([
    'debug.log',
    'flow.fail',
    'flow.stop',
    'flow.wait',
  ]);
  // A saved workflow can name a command that no longer exists.
  expect(registry.needsOf('android.retired')).toEqual(['android-system']);
});
