import {
  orchestratorErrorCodes,
  type OrchestratorErrorCode,
} from '@rebroid/core/contracts/error-codes';

export { orchestratorErrorCodes, type OrchestratorErrorCode };

const knownCodes = new Set<string>(orchestratorErrorCodes);

export const isOrchestratorErrorCode = (
  value: unknown,
): value is OrchestratorErrorCode =>
  typeof value === 'string' && knownCodes.has(value);

export const statusErrorCode = (status: number): OrchestratorErrorCode => {
  if (status === 400 || status === 422) return 'validation';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 405) return 'method_not_allowed';
  if (status === 409) return 'conflict';
  if (status === 413) return 'payload_too_large';
  if (status === 429) return 'rate_limited';
  if (status === 502) return 'upstream_error';
  if (status === 503) return 'unavailable';
  if (status === 504) return 'upstream_timeout';
  if (status >= 400 && status < 500) return 'bad_request';
  return 'internal';
};
