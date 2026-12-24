import type { WireError } from '@rebroid/agent-protocol';
import { z } from 'zod';
import { EngineError, engineErrorKinds } from '../contracts/engine-error';

const engineFailure = z.object({
  type: z.literal('engine'),
  kind: z.enum(engineErrorKinds).catch('failed'),
  message: z.string(),
});

/** What a failure looks like between an agent and Rebroid. Causes stay on the host. */
export const encodeEngineError = (error: unknown): WireError => {
  const { kind, message } =
    error instanceof EngineError ? error : new EngineError('failed');
  return { type: 'engine', kind, message };
};

/** The adapter's own error for a failure an agent reported. */
export const decodeEngineError = (wire: unknown): EngineError => {
  const failure = engineFailure.safeParse(wire);
  return failure.success
    ? new EngineError(failure.data.kind, failure.data.message)
    : new EngineError('failed');
};
