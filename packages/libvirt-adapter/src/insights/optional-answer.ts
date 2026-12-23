import { ErrorNumber } from '@rebroid/libvirt-rpc';
import { hasCode, optionalRead } from '../inventory/read-calls';

/** Errors that mean the host cannot answer this question, not that the call failed. */
const unavailableCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_NO_SUPPORT,
  ErrorNumber.ERR_OPERATION_INVALID,
  ErrorNumber.ERR_ARGUMENT_UNSUPPORTED,
  ErrorNumber.ERR_OPERATION_UNSUPPORTED,
  ErrorNumber.ERR_AGENT_UNRESPONSIVE,
  ErrorNumber.ERR_OPERATION_FAILED,
  ErrorNumber.ERR_INVALID_ARG,
]);

/** What the host says about a running machine, or null when it cannot. */
export const optionalAnswer = optionalRead(hasCode(unavailableCodes));
