import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import type { DeviceGuestShellPort } from '../../../device-runtime/contracts/device-guest-shell.port';
import type { RuntimeErrorClassifierPort } from '../../../device-runtime/contracts/runtime-error-classifier.port';
import { AndroidAppsTcpAdbService } from './android-apps-tcp-adb.service';

jest.mock('node:timers/promises', () => ({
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
    runWithOutput: jest.fn().mockResolvedValue(ready),
  };
  const engine = {
    isTransientTransportError: jest.fn().mockReturnValue(false),
  };
  const capabilities = { recordAdbAppRule: jest.fn() };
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
const firewall = (insert: 'ok' | 'fail' | 'no-owner') =>
  [
    'firewall_log() { printf "%s\\n" "$*" >> "${FIREWALL_LOG:-/dev/null}"; }',
    `firewall_insert() { case "$*" in *" -C "*) return 1;; *" -m owner "*) [ ${insert} = ok ];; *) [ ${insert} != fail ];; esac; }`,
    'iptables() { firewall_log iptables "$@"; firewall_insert "$@"; }',
    'ip6tables() { firewall_log ip6tables "$@"; firewall_insert "$@"; }',
  ].join('\n');
const runGuestScript = (command: string[], stubs: string[], env = {}) =>
  spawnSync('sh', ['-c', [...stubs, command.at(-1)].join('\n')], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });

describe('shared Android TCP ADB preparation', () => {
  afterEach(() => jest.useRealTimers());

  it.each([
    { persist: '5555', service: '', state: 'running', mutations: '' },
    { persist: '', service: '5555', state: 'running', mutations: '' },
    {
      persist: '5554',
      service: '5554',
      state: 'running',
      mutations:
        'setprop persist.adb.tcp.port 5555\nsetprop service.adb.tcp.port 5555\nstop adbd\nstart adbd\n',
    },
    {
      persist: '5555',
      service: '5555',
      state: 'stopped',
      mutations:
        'setprop persist.adb.tcp.port 5555\nsetprop service.adb.tcp.port 5555\nstart adbd\n',
    },
  ])(
    'keeps guest repair idempotent for $state adbd ($persist/$service)',
    async ({ persist, service, state, mutations }) => {
      const { preparation, exec } = setup();
      const deadline = new OperationDeadline(10_000);
      const signal = new AbortController().signal;
      await preparation.prepare(target, deadline, signal);
      const [, command, options] = exec.runWithOutput.mock.calls[0]!;
      const result = spawnSync(
        'sh',
        [
          '-c',
          [
            `getprop() { case "$1" in persist.adb.tcp.port) printf '%s' '${persist}';; service.adb.tcp.port) printf '%s' '${service}';; init.svc.adbd) printf '%s' '${state}';; esac; }`,
            'setprop() { printf "setprop %s %s\\n" "$1" "$2" >&2; }',
            'stop() { printf "stop %s\\n" "$1" >&2; }',
            'start() { printf "start %s\\n" "$1" >&2; }',
            firewall('ok'),
            command.at(-1),
          ].join('\n'),
        ],
        { encoding: 'utf8' },
      );
      expect(result.status).toBe(0);
      expect(result.stderr).toBe(mutations);
      expect(result.stdout).toContain(
        mutations ? 'restarted' : 'already enabled',
      );
      expect(options).toEqual({ deadline, signal, guestTimeoutMs: 10_000 });
    },
  );

  it('does not stop or start adbd after property setup fails', async () => {
    const { preparation, exec } = setup();
    await preparation.prepare(target, new OperationDeadline(10_000));
    const [, command] = exec.runWithOutput.mock.calls[0]!;
    const result = spawnSync(
      'sh',
      [
        '-c',
        [
          'getprop() { if [ "$1" = init.svc.adbd ]; then printf running; fi; }',
          'setprop() { return 13; }',
          'stop() { printf stopped; }',
          'start() { printf started; }',
          firewall('ok'),
          command.at(-1),
        ].join('\n'),
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(13);
    expect(result.stdout).toBe('');
  });

  const portRule = 'iptables -w 2 -I INPUT 1 -i lo -p tcp --dport 5555 -j DROP';
  const appRule =
    'iptables -w 2 -I OUTPUT 1 -p tcp -m owner --uid-owner 10000-2147483647 -m addrtype --dst-type LOCAL -j DROP';
  it.each([
    [true, [portRule, appRule]],
    [false, [portRule]],
  ])(
    'blocks apps from adbd before enabling TCP ADB (privileged: %s)',
    async (privileged, rules) => {
      const { preparation, exec } = setup(privileged);
      await preparation.prepare(target, new OperationDeadline(10_000));
      const [, command] = exec.runWithOutput.mock.calls[0]!;
      const log = join(tmpdir(), `adb-guard-${process.pid}.log`);
      const result = runGuestScript(
        command,
        [
          'getprop() { :; }',
          'setprop() { printf "setprop\\n" >> "$FIREWALL_LOG"; }',
          'stop() { :; }',
          'start() { :; }',
          firewall('ok'),
        ],
        { FIREWALL_LOG: log },
      );
      expect(result.status).toBe(0);
      const calls = readFileSync(log, 'utf8');
      rmSync(log, { force: true });
      for (const rule of rules) {
        expect(calls).toContain(rule);
        expect(calls).toContain(`ip6${rule.slice(2)}`);
      }
      expect(calls.includes('-m owner')).toBe(privileged);
      expect(calls.indexOf('-I INPUT')).toBeLessThan(calls.indexOf('setprop'));
    },
  );

  it('enables TCP ADB with the port rule alone when the host lacks the owner match', async () => {
    const { preparation, exec } = setup(true);
    await preparation.prepare(target, new OperationDeadline(10_000));
    const [, command] = exec.runWithOutput.mock.calls[0]!;
    const result = runGuestScript(command, [
      'getprop() { :; }',
      'setprop() { :; }',
      'stop() { :; }',
      'start() { :; }',
      firewall('no-owner'),
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADB app rule unavailable.');
    expect(result.stdout).toContain('restarted');
    expect(result.stderr).toBe('');
  });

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

  it('refuses to enable TCP ADB on a privileged device without the guard', async () => {
    const { preparation, exec } = setup(true);
    await preparation.prepare(target, new OperationDeadline(10_000));
    const [, command] = exec.runWithOutput.mock.calls[0]!;
    const result = runGuestScript(command, [
      'getprop() { :; }',
      'setprop() { printf setprop; }',
      'stop() { printf stopped; }',
      'start() { printf started; }',
      firewall('fail'),
    ]);
    expect(result.status).toBe(3);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Could not block apps');
  });

  it('continues without the guard on an unprivileged device', async () => {
    const { preparation, exec } = setup(false);
    await preparation.prepare(target, new OperationDeadline(10_000));
    const [, command] = exec.runWithOutput.mock.calls[0]!;
    const result = runGuestScript(command, [
      'getprop() { :; }',
      'setprop() { :; }',
      'stop() { :; }',
      'start() { :; }',
      firewall('fail'),
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADB guard unavailable.');
    expect(result.stdout).toContain('restarted');
  });

  it('retries transient failures at most three times inside one deadline', async () => {
    jest.useFakeTimers();
    const { preparation, exec, engine } = setup();
    const failure = new Error('connection reset');
    exec.runWithOutput.mockRejectedValue(failure);
    engine.isTransientTransportError.mockReturnValue(true);
    const pending = preparation.prepare(target, new OperationDeadline(10_000));
    const rejected = expect(pending).rejects.toBe(failure);
    await jest.advanceTimersByTimeAsync(2_000);
    await rejected;
    expect(exec.runWithOutput).toHaveBeenCalledTimes(3);
  });

  it('returns the shared preparation result after a transient retry', async () => {
    jest.useFakeTimers();
    const { preparation, exec, engine } = setup();
    exec.runWithOutput.mockRejectedValueOnce(new Error('reset'));
    engine.isTransientTransportError.mockReturnValue(true);
    const pending = preparation.prepare(target, new OperationDeadline(10_000));
    await jest.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toEqual(ready);
    expect(exec.runWithOutput).toHaveBeenCalledTimes(2);
  });

  it('does not retry a permanent command failure', async () => {
    const { preparation, exec } = setup();
    exec.runWithOutput.mockRejectedValue(new Error('setprop denied'));
    await expect(
      preparation.prepare(target, new OperationDeadline(10_000)),
    ).rejects.toThrow('setprop denied');
    expect(exec.runWithOutput).toHaveBeenCalledTimes(1);
  });

  it('stops retry admission when the deadline expires during backoff', async () => {
    jest.useFakeTimers();
    const { preparation, exec, engine } = setup();
    exec.runWithOutput.mockRejectedValue(new Error('reset'));
    engine.isTransientTransportError.mockReturnValue(true);
    const pending = preparation.prepare(target, new OperationDeadline(200));
    const rejected = expect(pending).rejects.toBeInstanceOf(
      OperationDeadlineExceededError,
    );
    await jest.advanceTimersByTimeAsync(200);
    await rejected;
    expect(exec.runWithOutput).toHaveBeenCalledTimes(1);
  });

  it('withdraws retry wait when the caller cancels', async () => {
    jest.useFakeTimers();
    const { preparation, exec, engine } = setup();
    exec.runWithOutput.mockRejectedValue(new Error('reset'));
    engine.isTransientTransportError.mockReturnValue(true);
    const controller = new AbortController();
    const pending = preparation.prepare(
      target,
      new OperationDeadline(10_000),
      controller.signal,
    );
    const rejected = expect(pending).rejects.toThrow('cancelled');
    await jest.advanceTimersByTimeAsync(1);
    controller.abort(new Error('cancelled'));
    await rejected;
    await jest.advanceTimersByTimeAsync(2_000);
    expect(exec.runWithOutput).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch cancelled or expired preparation', async () => {
    const { preparation, exec } = setup();
    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    await expect(
      preparation.prepare(
        target,
        new OperationDeadline(10_000),
        controller.signal,
      ),
    ).rejects.toThrow('cancelled');
    await expect(
      preparation.prepare(target, new OperationDeadline(0)),
    ).rejects.toBeInstanceOf(OperationDeadlineExceededError);
    expect(exec.runWithOutput).not.toHaveBeenCalled();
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
