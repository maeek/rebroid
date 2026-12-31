import { describe, it, expect, vi } from 'vitest';
import { OperationDeadline } from '../../../common/operation-deadline';
import type { DeviceGuestShellPort } from '../../../device-runtime/contracts/device-guest-shell.port';
import type { RuntimeErrorClassifierPort } from '../../../device-runtime/contracts/runtime-error-classifier.port';
import { AndroidAppsTcpAdbService } from './android-apps-tcp-adb.service';

vi.mock('node:timers/promises', () => ({
  setTimeout: (
    ms: number,
    _value: unknown,
    options?: { signal?: AbortSignal },
  ) =>
    new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(options?.signal?.reason);
      };
      const timer = setTimeout(() => {
        options?.signal?.removeEventListener('abort', abort);
        resolve();
      }, ms);
      options?.signal?.addEventListener('abort', abort, { once: true });
      if (options?.signal?.aborted) abort();
    }),
}));

const target = { containerId: 'container-1', adbPort: 5555 };
const ready = { stdout: 'ready', stderr: '', exitCode: 0 };
const setup = (privileged = true) => {
  const exec = {
    runWithOutput: vi.fn().mockResolvedValue(ready),
  };
  const engine = {
    isTransientTransportError: vi.fn().mockReturnValue(false),
  };
  const capabilities = { recordAdbAppRule: vi.fn() };
  return {
    exec,
    engine,
    capabilities,
    preparation: new AndroidAppsTcpAdbService(
      exec as unknown as DeviceGuestShellPort,
      engine as unknown as RuntimeErrorClassifierPort,
      { privileged } as never,
      capabilities,
    ),
  };
};
// Stand-ins for the guest's iptables tools. The rule is missing until it is inserted.
// With 'no-owner' the kernel lacks the owner and addrtype matches, so only the port rule installs.

describe('shared Android TCP ADB preparation', () => {
  it.each([
    ['records reduced protection', 'ADB app rule unavailable.\nok', false],
    ['records full protection', 'ok', true],
  ])(
    '%s for the host from a privileged device',
    async (_name, stdout, full) => {
      const { preparation, exec, capabilities } = setup(true);
      exec.runWithOutput.mockResolvedValue({ stdout, stderr: '', exitCode: 0 });
      await preparation.prepare(target, new OperationDeadline(10_000));
      expect(capabilities.recordAdbAppRule).toHaveBeenCalledWith(full);
    },
  );

  it('records nothing for the host from an unprivileged device', async () => {
    const { preparation, capabilities } = setup(false);
    await preparation.prepare(target, new OperationDeadline(10_000));
    expect(capabilities.recordAdbAppRule).not.toHaveBeenCalled();
  });

  it('retries transient failures at most three times inside one deadline', async () => {
    vi.useFakeTimers();
    const { preparation, exec, engine } = setup();
    const failure = new Error('connection reset');
    exec.runWithOutput.mockRejectedValue(failure);
    engine.isTransientTransportError.mockReturnValue(true);
    const pending = preparation.prepare(target, new OperationDeadline(10_000));
    const rejected = expect(pending).rejects.toBe(failure);
    await vi.advanceTimersByTimeAsync(2_000);
    await rejected;
    expect(exec.runWithOutput).toHaveBeenCalledTimes(3);
  });

  it('does not retry a permanent command failure', async () => {
    const { preparation, exec } = setup();
    exec.runWithOutput.mockRejectedValue(new Error('setprop denied'));
    await expect(
      preparation.prepare(target, new OperationDeadline(10_000)),
    ).rejects.toThrow('setprop denied');
    expect(exec.runWithOutput).toHaveBeenCalledTimes(1);
  });

  it.each([0, 65536, 3.5, Number.NaN])(
    'rejects invalid port %s before guest execution',
    async (adbPort) => {
      const { preparation, exec } = setup();
      await expect(
        preparation.prepare(
          { ...target, adbPort },
          new OperationDeadline(10_000),
        ),
      ).rejects.toThrow('valid TCP ADB port');
      expect(exec.runWithOutput).not.toHaveBeenCalled();
    },
  );
});
