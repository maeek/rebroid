import type { ConsoleSession } from '@rebroid/core/virtual-machines/console';
import type { RemoteDesktopSession } from '@rebroid/core/contracts/remote-desktops';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
} from '../../console-sessions/vnc/console-session-policy';
import type {
  MintedConnection,
  MintedConsole,
} from '../console/sessions/console-session.service';
import {
  consoleSessionsPath,
  type VmConsoleSession,
} from '../console/sessions/console-session';

const pathOf = ({ id }: VmConsoleSession) => `${consoleSessionsPath}/${id}`;
const expiryOf = ({ admitBy }: VmConsoleSession) =>
  new Date(admitBy).toISOString();

/** The response of a mint. `socket` and every other host detail of the console info stay out. */
export const consoleSessionDto = ({
  session,
  protocol,
  info,
  signIn,
}: MintedConsole): ConsoleSession => ({
  sessionId: session.id,
  protocol,
  path: pathOf(session),
  expiresAt: expiryOf(session),
  capabilities: capabilitiesOfPolicy(consolePolicyOf(session.capabilities)),
  clipboard: info.clipboard.state,
  pointer: info.pointer,
  resizable: 'unknown',
  signIn,
});

/** The response of a mint for a linked remote desktop, which knows nothing of the VNC console. */
export const connectionSessionDto = ({
  session,
  signIn,
}: MintedConnection): RemoteDesktopSession => ({
  sessionId: session.id,
  protocol: session.protocol,
  path: pathOf(session),
  expiresAt: expiryOf(session),
  signIn,
});
