import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type {
  ConsoleSession,
  ConsoleSessionData,
} from '../../../console-sessions/console-session.store';
import type { RemoteDesktopOptions } from '@rebroid/core/contracts/remote-desktops';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type { ConsoleCapabilities } from '../../../console-sessions/vnc/console-session-policy';
import type { ConnectionTarget } from '../../metadata/machine-metadata.rules';

/** The path of a session's browser WebSocket, behind the edge's `/console/vm/sessions/` location. */
export const consoleSessionsPath = '/console/vm/sessions';

/** A viewer's session on the console of one run of a machine, or on a remote desktop linked to it. */
export interface VmConsoleSessionData extends ConsoleSessionData {
  readonly scope: 'all' | 'owner';
  readonly protocol: RemoteDesktopProtocol;
  /** The linked remote desktop, as it was when the session was minted. Null for the machine's own console. */
  readonly connection: ConnectionTarget | null;
  /** How the linked remote desktop is opened. Null for the machine's own console. */
  readonly settings: RemoteDesktopOptions | null;
  /** The person is asked, also with a saved sign-in. */
  readonly askSignIn: boolean;
  /** An SSH session for the files of the computer, without a terminal. */
  readonly filesOnly: boolean;
  /** The user opened it knowing that a workflow uses the machine. Not used for the machine's VNC console. */
  readonly duringAutomation: boolean;
  readonly hostId: string;
  /** In lower case, as in every event. */
  readonly uuid: string;
  /** The run the session was minted for. */
  readonly runId: number;
  /** What web granted the user when the session was minted. */
  readonly capabilities: ConsoleCapabilities;
}

export type VmConsoleSession = ConsoleSession<VmConsoleSessionData>;

/**
 * Whether the session ends when a workflow blocks viewers' input, and has to
 * be asked for while one runs. Rebroid can drop the input of the machine's own
 * VNC console and nothing else's: it does not read an RDP session, and a
 * terminal or a screen inside the guest acts on the machine in other ways.
 */
export const givesWayToWorkflows = ({
  protocol,
  connection,
}: Pick<VmConsoleSessionData, 'protocol' | 'connection'>): boolean =>
  protocol === 'rdp' || connection !== null;

/** The key that the sessions of one machine share. */
export const consoleTargetKeyOf = ({ hostId, uuid }: MachineRef) =>
  `${hostId}/${uuid.toLowerCase()}`;
