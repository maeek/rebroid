import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';

/** What a process of the run does when it is asked. Values travel as JSON. */
type Commands = Record<string, (input: never) => unknown>;

type Reply = { result: unknown } | { error: string };

/** Answers the commands of the process that started this one, one at a time. */
export const serveCommands = (commands: Commands) => {
  process.on('message', ({ name, input }: { name: string; input: never }) => {
    void (async (): Promise<Reply> => {
      try {
        return { result: (await commands[name](input)) ?? null };
      } catch (error) {
        return { error: error instanceof Error ? error.stack! : String(error) };
      }
    })().then((reply) => process.send?.(reply));
  });
  process.once('disconnect', () => process.exit());
};

/** A process of its own for one side of a run. */
export class Role<Served extends Commands> {
  private readonly child: ChildProcess;

  constructor(private readonly file: string) {
    // It inherits the flags that load TypeScript.
    this.child = fork(file);
  }

  async ask<Name extends keyof Served & string>(
    name: Name,
    input: Parameters<Served[Name]>[0],
  ): Promise<Awaited<ReturnType<Served[Name]>>> {
    const exited = new AbortController();
    this.child.send({ name, input });
    const reply = await Promise.race([
      once(this.child, 'message', { signal: exited.signal }).then(
        ([message]) => message as Reply,
      ),
      once(this.child, 'exit', { signal: exited.signal }).then((): Reply => ({
        error: `${this.file} ended during ${name}.`,
      })),
    ]).finally(() => exited.abort());
    if ('error' in reply) throw new Error(reply.error);
    return reply.result as Awaited<ReturnType<Served[Name]>>;
  }

  stop() {
    this.child.kill('SIGKILL');
  }
}

/** The processor time of this process while it is measured, as a share of one core. */
export class CpuMeter {
  private startedAt = 0;
  private atStart = process.cpuUsage();

  begin() {
    this.startedAt = performance.now();
    this.atStart = process.cpuUsage();
  }

  share() {
    const { user, system } = process.cpuUsage(this.atStart);
    return (user + system) / 1_000 / (performance.now() - this.startedAt);
  }
}
