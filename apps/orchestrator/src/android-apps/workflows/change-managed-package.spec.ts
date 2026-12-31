import { describe, it, expect, vi } from 'vitest';
import { changeManagedPackage } from './change-managed-package';

const packageName = 'com.example.app';
const limits = { timeoutMs: 5_000 };

const open = (
  answer: { exitCode?: number; stdout?: string; stderr?: string },
  installed = true,
) => {
  const run = vi.fn(async (command: string) =>
    /force-stop|pm clear|pm uninstall/.test(command)
      ? { exitCode: 0, stdout: '', stderr: '', ...answer }
      : {
          exitCode: installed ? 0 : 1,
          stdout: installed ? 'package:/data/app/base.apk\n' : '',
          stderr: '',
        },
  );
  return { run, shell: { run } as never };
};

describe('changeManagedPackage', () => {
  it.each([
    ['stop', '', `am force-stop ${packageName}`],
    ['clearData', 'Success\n', `pm clear ${packageName}`],
    ['uninstall', 'Success\n', `pm uninstall ${packageName}`],
  ] as const)('runs %s', async (change, stdout, command) => {
    const { shell, run } = open({ stdout });
    await expect(
      changeManagedPackage(shell, change, packageName, limits),
    ).resolves.toEqual({ installed: true, done: true, reason: null });
    expect(run).toHaveBeenLastCalledWith(command, limits);
  });

  it('does not take exit code 0 for success', async () => {
    const { shell } = open({
      stdout: 'Failure [DELETE_FAILED_INTERNAL_ERROR]',
    });
    await expect(
      changeManagedPackage(shell, 'uninstall', packageName, limits),
    ).resolves.toEqual({
      installed: true,
      done: false,
      reason: 'Failure [DELETE_FAILED_INTERNAL_ERROR]',
    });
  });

  it('changes nothing without the app', async () => {
    const { shell, run } = open({}, false);
    await expect(
      changeManagedPackage(shell, 'clearData', packageName, limits),
    ).resolves.toMatchObject({ installed: false, done: false });
    expect(run.mock.calls.flat().join()).not.toContain('pm clear');
  });
});
