import type { AgentLog } from '@rebroid/agent-protocol';

const silent: AgentLog = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

let sink = silent;

/** Sends every log line of the adapter to `log`. Until then there are none. */
export const useAdapterLog = (log: AgentLog): void => {
  sink = log;
};

/** A logger whose lines carry `name` as their `context`. */
export const adapterLogger = (name: string) => {
  const write =
    (level: 'debug' | 'warn' | 'error') =>
    (message: string): void =>
      sink[level](message, { context: name });
  return { debug: write('debug'), warn: write('warn'), error: write('error') };
};

export type AdapterLogger = ReturnType<typeof adapterLogger>;
