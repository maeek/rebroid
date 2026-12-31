import { describe, it, expect, vi } from 'vitest';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import { commandRegistry } from '../testing/command-registry';

const registry = commandRegistry();
const read = (input: Record<string, unknown>) =>
  registry.normalizeInput('container.exec', input);

describe('the command step of containers', () => {
  it('keeps the program and its arguments as they were written', () => {
    const command = ['sh', '-c', ' echo "$(id)"; ls  ', '', 'a b'];
    expect(read({ command })).toEqual({ command, timeoutMs: 60_000 });
    const whole = {
      command: ['id'],
      user: 'www-data:1000',
      workingDirectory: '/srv/app',
      timeoutMs: 3_600_000,
    };
    expect(read(whole)).toEqual(whole);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a line instead of a list', { command: 'ls -l' }],
    ['no program', { command: [] }],
    ['an empty program', { command: ['', 'x'] }],
    ['a value of another step', { command: ['echo', { $ref: {} }] }],
    ['a NUL', { command: ['echo', 'a\0b'] }],
    ['too many arguments', { command: Array(65).fill('x') }],
    ['a long argument', { command: ['echo', 'x'.repeat(4_097)] }],
    [
      'more than 16 KiB',
      { command: ['echo', ...Array(4).fill('ą'.repeat(2_048)), 'x'] },
    ],
    ['a user with options', { command: ['id'], user: '--root' }],
    ['a relative folder', { command: ['id'], workingDirectory: 'srv' }],
    ['a short limit', { command: ['id'], timeoutMs: 999 }],
    ['a long limit', { command: ['id'], timeoutMs: 3_600_001 }],
  ])('refuses %s', (_, input) => {
    expect(() => read(input)).toThrow('Invalid input for container.exec');
  });

  it('succeeds only with the exit code 0', async () => {
    const output = {
      exitCode: 0,
      stdout: 'ok',
      stderr: '',
      outputTruncated: false,
      outputIsText: true,
    };
    const run = vi.fn(async () => output);
    const execute = () =>
      registry.execute('container.exec', { command: ['id'] }, {
        commands: { run },
      } as never);
    await expect(execute()).resolves.toMatchObject({ data: output });
    expect(run).toHaveBeenCalledWith(
      { command: ['id'] },
      { timeoutMs: 60_000, signal: undefined },
    );
    run.mockResolvedValue({ ...output, exitCode: 137 });
    const failure = await execute().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TargetOperationError);
    expect(failure).toMatchObject({
      message: 'The command ended with exit code 137.',
      outcome: 'failed',
      data: { stdout: 'ok', exitCode: 137 },
    });
  });
});
