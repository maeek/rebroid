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
      'machine.waitForState': ['state'],
      'machine.createSnapshot': ['snapshots'],
      'machine.revertSnapshot': ['snapshots'],
    });
  });

  it.each(['', '-first', 'before update', '../base', 'n'.repeat(65)])(
    'refuses the snapshot name "%s", as the machine page does',
    (name) => {
      for (const uses of ['machine.createSnapshot', 'machine.revertSnapshot'])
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

it('lets the steps that touch no machine run anywhere, and leaves every other one to Android', () => {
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
  expect(registry.needsOf('android.tap')).toEqual(['android']);
  // A saved workflow can name a command that no longer exists.
  expect(registry.needsOf('android.retired')).toEqual(['android']);
});
