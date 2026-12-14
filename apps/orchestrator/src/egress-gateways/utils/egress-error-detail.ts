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
