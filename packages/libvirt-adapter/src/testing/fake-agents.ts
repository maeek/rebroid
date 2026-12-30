import {
  type AgentAccess,
  AgentLinkError,
  type AgentService,
  type AgentSession,
  type AgentStatus,
  OperationFailedError,
  type ServedOperation,
} from '@rebroid/agent-protocol';

/** The link to one host's agent, whose status a test sets. */
export class FakeAgents implements AgentAccess {
  /** The host that is let in; null while none is. */
  accepted: string | null = null;
  #listener: (status: AgentStatus) => void = () => undefined;
  #status: AgentStatus = { status: 'connecting' };

  accept(hostId: string, listener: (status: AgentStatus) => void): () => void {
    this.accepted = hostId;
    this.#listener = listener;
    listener(this.#status);
    return () => {
      this.accepted = null;
      this.#listener = () => undefined;
    };
  }

  tell(status: AgentStatus): void {
    this.#status = status;
    this.#listener(status);
  }

  connect(session: AgentSession): void {
    this.tell({ status: 'connected', session, duplicate: null });
  }
}

const overTheWire = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

/** The session of an agent that serves `service` in this process, `offsetMs` behind its clock. */
export const sessionOver = (
  service: AgentService,
  offsetMs = 0,
): AgentSession => {
  const operationOf = <Kind extends ServedOperation['kind']>(
    name: string,
    ...kinds: Kind[]
  ) => {
    const operation = service.operations[name];
    if (!kinds.some((kind) => kind === operation?.kind)) {
      throw new AgentLinkError('unsupported');
    }
    return operation as Extract<ServedOperation, { kind: Kind }>;
  };
  const inputOf = (
    operation: Exclude<ServedOperation, { kind: 'feed' }>,
    args: readonly unknown[],
  ): unknown[] => {
    const sent = [...args];
    while (sent.length > 0 && sent.at(-1) === undefined) sent.pop();
    const input = operation.input.safeParse(overTheWire(sent));
    if (!input.success) throw new AgentLinkError('rejected');
    return input.data;
  };
  const served = async <Result>(
    name: string,
    work: Promise<Result>,
  ): Promise<Result> => {
    try {
      return await work;
    } catch (error) {
      throw new OperationFailedError(service.encodeError(error, name));
    }
  };
  const never = new AbortController().signal;
  return {
    version: 'v0.0.0-test',
    address: '127.0.0.1',
    services: [service.name],
    operations: new Map(
      Object.entries(service.operations).map(([name, { revision = 1 }]) => [
        name,
        revision,
      ]),
    ),
    call: async (name, args, { signal = never }) => {
      const operation = operationOf(name, 'read', 'change');
      const input = inputOf(operation, args);
      const result = await served(name, operation.run(input, signal));
      return { result: overTheWire(result), offsetMs };
    },
    openDuplex: async (name, args, { signal = never }) => {
      const operation = operationOf(name, 'duplex');
      return served(name, operation.open(inputOf(operation, args), signal));
    },
    upload: async (name, args, body, { signal = never }) => {
      const operation = operationOf(name, 'upload');
      await served(
        name,
        operation.receive(inputOf(operation, args), body, signal),
      );
    },
    watch: (name, { frame }) => {
      const ending = new AbortController();
      const { feed } = operationOf(name, 'feed');
      const lines: unknown[] = [];
      feed((line) => {
        lines.push(overTheWire(line));
        queueMicrotask(() => {
          if (!ending.signal.aborted) frame(lines.shift());
        });
      }, ending.signal);
      return () => ending.abort();
    },
  };
};
