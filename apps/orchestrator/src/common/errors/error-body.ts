import type { OrchestratorErrorCode } from './error-codes';

export type ErrorBodyOptions = {
  /** Request fields the error refers to, for inline validation. */
  fields?: string[];
  /** Whether repeating the same request can succeed without other changes. */
  retryable?: boolean;
  /** Extra machine-readable context, such as the feature key. */
  [key: string]: unknown;
};

/**
 * Builds the body for an HttpException with a registered code. The message is
 * written for operators; the web decides by code whether to show it.
 */
export const errorBody = (
  code: OrchestratorErrorCode,
  message: string,
  options: ErrorBodyOptions = {},
) => ({ ...options, code, message });
