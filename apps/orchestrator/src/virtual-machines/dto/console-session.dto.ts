import type { ConsoleSession } from '@rebroid/core/virtual-machines/console';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
} from '../console/sessions/console-session-policy';
import type { MintedConsole } from '../console/sessions/console-session.service';
import { consoleSessionsPath } from '../console/sessions/console-session';

/** The response of a mint. `socket` and every other host detail of the console info stay out. */
export const consoleSessionDto = ({
  session,
  info,
}: MintedConsole): ConsoleSession => ({
  sessionId: session.id,
  protocol: session.protocol,
  path: `${consoleSessionsPath}/${session.id}`,
  expiresAt: new Date(session.admitBy).toISOString(),
  capabilities: capabilitiesOfPolicy(consolePolicyOf(session.capabilities)),
  clipboard: info.clipboard.state,
  pointer: info.pointer,
  resizable: 'unknown',
});
