import { getErrorMessage } from '../../common/error-message';

const MAX_REASON_DETAIL = 300;

/** A Docker error as one sentence for a gateway's reason, without its HTTP prefix, capped in length. */
export const dockerErrorDetail = (error: unknown) => {
  const message = getErrorMessage(error)
    .replace(/^\(HTTP code \d+\)\s*(server error|unexpected)?\s*-?\s*/i, '')
    .trim();
  const detail =
    message.length > MAX_REASON_DETAIL
      ? `${message.slice(0, MAX_REASON_DETAIL)}…`
      : message;
  return /[.!?…]$/.test(detail) ? detail : `${detail}.`;
};

/**
 * The error with every cause it wraps, for the orchestrator log only: the
 * messages Rebroid shows leave Docker's and the route helper's errors out.
 */
export const errorWithCauses = (error: unknown): string => {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && depth < 4; depth += 1) {
    if (current instanceof AggregateError)
      parts.push(...current.errors.map((item) => getErrorMessage(item)));
    else parts.push(getErrorMessage(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return [...new Set(parts)].join(' <- ');
};
