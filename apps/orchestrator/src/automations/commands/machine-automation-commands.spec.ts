import { describe, it, expect } from 'vitest';
import { commandRegistry } from '../testing/command-registry';
import { createMachineAutomationCommands } from './machine-automation-commands';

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

  it.each([
    ['machine.shutdown', 'shutdown', 'already-off', 'is already off'],
    ['machine.shutdown', 'shutdown', 'off', 'Turned the machine off'],
    ['machine.shutdown', 'shutdown', 'requested', 'Asked the machine to shut'],
    ['machine.forceOff', 'forceOff', 'already-off', 'is already off'],
    ['machine.restart', 'restart', 'restarted', 'Restarted the machine'],
    ['machine.restart', 'restart', 'requested', 'Asked the machine to restart'],
  ])(
    '%s says what happened: %s answers %s',
    async (uses, port, result, text) => {
      const command = createMachineAutomationCommands().find(
        (one) => one.uses === uses,
      )!;
      const { summary } = await command.execute({}, {
        power: { [port]: async () => result },
      } as never);
      expect(summary).toContain(text);
    },
  );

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
