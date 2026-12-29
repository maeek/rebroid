export const engineErrorKinds = [
  'not-found',
  'conflict',
  /** A rule of Rebroid or of the host agent, not the engine, said no. */
  'refused',
  'too-large',
  'unavailable',
  'unsupported',
  'timeout',
  /** The request was sent and its answer was lost. */
  'connection-lost',
  'failed',
] as const;

export type EngineErrorKind = (typeof engineErrorKinds)[number];

const maxMessageLength = 300;

const defaultMessages: Record<EngineErrorKind, string> = {
  'not-found': 'This resource no longer exists.',
  conflict: 'The container engine refused the request.',
  refused: 'This change is not allowed.',
  'too-large': 'The answer of the container engine is too large.',
  unavailable: 'The container engine is unavailable.',
  unsupported: 'The agent of this host is too old for this. Update it first.',
  timeout: 'The container engine did not answer in time.',
  'connection-lost': 'The connection to the container engine was lost.',
  failed: 'The container engine could not complete the operation.',
};

const oneLine = (message: string) =>
  message
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .trim()
    .slice(0, maxMessageLength);

/**
 * A failure of an engine operation. Its message is one short line that is safe
 * to show: the engine's own text stays in the cause, on the engine's host.
 */
export class EngineError extends Error {
  override name = 'EngineError';

  constructor(
    readonly kind: EngineErrorKind,
    message?: string,
    options?: ErrorOptions,
  ) {
    super(oneLine(message ?? '') || defaultMessages[kind], options);
  }
}

/** Whether a change that failed like this may have been made all the same. */
export const mayHaveRun = (error: unknown): boolean =>
  error instanceof EngineError &&
  (error.kind === 'connection-lost' || error.kind === 'timeout');
