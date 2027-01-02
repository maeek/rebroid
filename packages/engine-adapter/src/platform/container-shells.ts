import type { Duplex } from 'node:stream';
import { EngineError } from '../contracts/engine-error';
import {
  unknownShellUser,
  type EngineRef,
  type ShellRequest,
  type ShellSize,
} from '../contracts/engine-ports';
import type { LocalEngine } from '../engine/local-engine';
import type { EngineGuard } from './engine-guard';
import {
  ContainerRunChangedError,
  openContainerShell,
  type ContainerShell,
} from './container-shell';

/** More than the terminals that one Rebroid opens. */
const maxShells = 16;
/** How long the exit code of a shell waits for whoever opened it. */
const keepEndedMs = 30_000;

const unknownShell = 'This terminal is no longer open.';

interface OpenShell {
  containerId: string;
  /** Null while it opens. */
  shell: ContainerShell | null;
  hasEnded: boolean;
}

/**
 * The shells that somebody opened through the ports. One ends with its stream,
 * whatever becomes of who opened it, so a lost link leaves no process behind.
 */
export class ContainerShells {
  private readonly shells = new Map<string, OpenShell>();

  constructor(
    private readonly engine: LocalEngine,
    private readonly guard: EngineGuard,
  ) {}

  async open(
    { id }: EngineRef,
    { shellId, startedAt, user }: ShellRequest,
    signal: AbortSignal | undefined,
  ): Promise<Duplex> {
    if (this.shells.has(shellId))
      throw new EngineError('conflict', 'This terminal is open already.');
    const open = [...this.shells.values()].filter(({ hasEnded }) => !hasEnded);
    if (open.length >= maxShells)
      throw new EngineError(
        'refused',
        'Too many terminals are open on this host.',
      );
    const entry: OpenShell = { containerId: id, shell: null, hasEnded: false };
    this.shells.set(shellId, entry);
    try {
      const shell = await openContainerShell(
        this.engine.streamDocker,
        {
          containerId: id,
          startedAt,
          user: user ?? undefined,
          kind: 'ordinary',
          check: (container) => {
            const refusal =
              this.guard.container(container) ??
              this.guard.labelled(container.Config?.Labels ?? {});
            if (refusal) throw new EngineError('refused', refusal);
          },
        },
        signal ?? new AbortController().signal,
      );
      entry.shell = shell;
      shell.stream.once('close', () => {
        entry.hasEnded = true;
        void shell.close().catch(() => undefined);
        setTimeout(() => this.shells.delete(shellId), keepEndedMs).unref();
      });
      return shell.stream;
    } catch (error) {
      this.shells.delete(shellId);
      if (error instanceof ContainerRunChangedError)
        throw new EngineError('conflict', error.message, { cause: error });
      // Engines report an unknown exec user as a failed exec.
      if (
        user &&
        error instanceof Error &&
        /\b(user|passwd)\b/i.test(error.message)
      )
        throw new EngineError('refused', unknownShellUser, { cause: error });
      throw error;
    }
  }

  async resize({ id }: EngineRef, shellId: string, { cols, rows }: ShellSize) {
    await this.of(id, shellId).resize(cols, rows);
  }

  async close({ id }: EngineRef, shellId: string) {
    return { exitCode: await this.of(id, shellId).close() };
  }

  private of(containerId: string, shellId: string): ContainerShell {
    const entry = this.shells.get(shellId);
    if (!entry?.shell || entry.containerId !== containerId)
      throw new EngineError('not-found', unknownShell);
    return entry.shell;
  }
}
