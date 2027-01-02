import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { Duplex } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

// Docker has no per-exec signal operation. Match this exec inside the target
// PID namespace and signal it using the same container user that started it.
const terminateShell = `
for process in /proc/[0-9]*; do
  if (tr '\\000' '\\n' < "$process/environ") 2>/dev/null | grep -Fxq "REBROID_TERMINAL_EXEC=$1"; then
    kill -KILL "\${process##*/}" 2>/dev/null || :
  fi
done
`;

const maxShellSeconds = 1_800;

/** The guest timeout also bounds a shell when the orchestrator dies before cleanup. */
const deviceShell = ['timeout', '-k', '5s', `${maxShellSeconds}s`, 'sh', '-i'];

/**
 * Images differ in their shells and in `timeout`. GNU's puts its command in
 * the background, where an interactive shell cannot read, unless told
 * otherwise. BusyBox's does not know that option and does not need it. An
 * image without a usable one gets a shell that only the cleanup ends.
 */
const ordinaryShellScript = `
shell=sh
command -v bash >/dev/null 2>&1 && shell=bash
if timeout --foreground -k 1 1 true >/dev/null 2>&1; then
  exec timeout --foreground -k 5 ${maxShellSeconds} "$shell" -i
elif timeout -k 1 1 true >/dev/null 2>&1; then
  exec timeout -k 5 ${maxShellSeconds} "$shell" -i
fi
exec "$shell" -i
`;

/** The container stopped, was paused or started again since it was looked at. */
export class ContainerRunChangedError extends Error {
  override name = 'ContainerRunChangedError';
  constructor() {
    super('This container is no longer running as it was.');
  }
}

export interface ContainerShellRequest {
  containerId: string;
  /** Of the run that was looked at, as the engine says it. */
  startedAt: string;
  /** The container's own user without one. */
  user: string | undefined;
  /**
   * `device` is an Android runtime, which has only `sh` and processes of its
   * own. An `ordinary` container opens the best shell that its image has.
   */
  kind: 'device' | 'ordinary';
  /** Throws for a container that may not have a shell. */
  check?: (container: Dockerode.ContainerInspectInfo) => void;
}

export interface ContainerShell {
  stream: Duplex;
  resize(cols: number, rows: number): Promise<void>;
  /** Ends the shell with what it started, and answers its exit code when the engine knows it. */
  close(): Promise<number | null>;
}

/** Opens an interactive shell. `docker` must be a client without a timeout of its own. */
export const openContainerShell = async (
  docker: Dockerode,
  { containerId, startedAt, user, kind, check }: ContainerShellRequest,
  signal: AbortSignal,
): Promise<ContainerShell> => {
  const container = docker.getContainer(containerId);
  const setup = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
  const current = await container.inspect({ abortSignal: setup });
  if (
    current.Id !== containerId ||
    !current.State.Running ||
    current.State.Paused ||
    current.State.Restarting ||
    current.State.StartedAt !== startedAt ||
    (kind === 'device' &&
      current.HostConfig.PidMode &&
      current.HostConfig.PidMode !== 'private')
  ) {
    throw new ContainerRunChangedError();
  }
  check?.(current);
  const marker = randomUUID();
  const exec = await container.exec({
    Cmd: kind === 'device' ? deviceShell : ['sh', '-c', ordinaryShellScript],
    User: user,
    Env: ['TERM=xterm-256color', `REBROID_TERMINAL_EXEC=${marker}`],
    Tty: true,
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Privileged: false,
    abortSignal: setup,
  });
  setup.throwIfAborted();

  let stream: Duplex | undefined;
  let closing: Promise<number | null> | undefined;
  let attached = false;
  const close = () => {
    stream?.destroy();
    closing ??= terminate(
      container,
      exec,
      user,
      marker,
      startedAt,
      attached,
      kind,
    );
    return closing;
  };
  try {
    const attachment = await exec.start({
      hijack: true,
      stdin: true,
      Tty: true,
      abortSignal: setup,
    });
    if (!(attachment instanceof Duplex)) {
      throw new Error('Docker did not return an interactive stream.');
    }
    stream = attachment;
    attached = true;
    stream.pause();
    // docker-modem can emit an error between upgrade and consumer attachment.
    stream.on('error', () => undefined);
    setup.throwIfAborted();
    return {
      stream,
      resize: async (cols, rows) => {
        try {
          await exec.resize({
            w: cols,
            h: rows,
            abortSignal: AbortSignal.timeout(2_000),
          });
        } catch (error) {
          // The Podman compatibility endpoint returns Created on success.
          if (dockerStatus(error) !== 201) throw error;
        }
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
};

const terminate = async (
  container: Dockerode.Container,
  exec: Dockerode.Exec,
  user: string | undefined,
  marker: string,
  startedAt: string,
  attached: boolean,
  kind: 'device' | 'ordinary',
): Promise<number | null> => {
  const signal = AbortSignal.timeout(4_000);
  for (let attempt = 0; attempt < 8; attempt++) {
    const state = await exec
      .inspect({ abortSignal: signal })
      .catch(ignoreMissingExec);
    if (!state) return null;
    if (
      !state.Running &&
      state.ExitCode !== null &&
      (attached || state.ExitCode !== 0)
    ) {
      return state.ExitCode;
    }
    if (state.Running && (attempt === 0 || attempt === 3 || attempt === 6)) {
      const current = await container
        .inspect({ abortSignal: signal })
        .catch(ignoreMissingExec);
      if (
        !current ||
        !current.State.Running ||
        current.State.StartedAt !== startedAt
      )
        return null;
      const cleanup = await container.exec({
        Cmd: [
          // An ordinary image may lack `timeout`, and the script ends by itself.
          ...(kind === 'device' ? ['timeout', '-k', '1s', '2s'] : []),
          'sh',
          '-c',
          terminateShell,
          'rebroid-terminal-cleanup',
          marker,
        ],
        User: user,
        abortSignal: signal,
      });
      await cleanup.start({ Detach: true, abortSignal: signal });
    }
    // A hijacked start can acknowledge before the process is visible in /proc.
    await delay(150, undefined, { signal });
  }
  const state = await exec
    .inspect({ abortSignal: signal })
    .catch(ignoreMissingExec);
  if (state?.Running)
    throw new Error('Terminal process exit could not be verified.');
  return state?.ExitCode ?? null;
};

const dockerStatus = (error: unknown) =>
  typeof error === 'object' && error !== null && 'statusCode' in error
    ? error.statusCode
    : undefined;

const ignoreMissingExec = (error: unknown) => {
  if (dockerStatus(error) === 404) return null;
  throw error;
};
