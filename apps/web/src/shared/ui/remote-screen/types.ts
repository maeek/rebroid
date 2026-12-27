import type { RemoteIdentity } from './identity-dialog'
import type { RemoteDesktopOptions, RemoteDesktopTicket } from '@/shared/contracts/remote-desktops'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import type { SessionFiles } from '@/shared/ui/machine-files/session-files'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import type { Route } from 'next'

/**
 * A computer that Rebroid only connects to, for `RemoteScreen`. Give the screen a `key` of the target: what a person
 * typed for one computer must never reach another.
 */
export type RemoteScreenProps = {
  protocol: RemoteDesktopProtocol
  name: string
  /** The user name to fill in when a person signs in. */
  username?: string
  /** The saved sign-in that is used. Once it did not work, the person is asked. Null asks each time. */
  signInId?: string | null
  /** The settings of the protocol. */
  options?: RemoteDesktopOptions
  /**
   * Mints a session, on every connect and reconnect. `url` is the absolute `wss:` URL. With `askSignIn` the saved
   * sign-in is left out.
   */
  createSession: (
    signal: AbortSignal,
    choice: { askSignIn: boolean }
  ) => Promise<Pick<RemoteDesktopTicket, 'url' | 'signIn'>>
  /** The BFF route that mints the sessions. The files of an SSH session are below it. */
  sessionsUrl: string
  /** Reads the trusted and the offered identity. The screen calls it when another computer answered, also after its page is gone. */
  readIdentity: () => Promise<RemoteIdentity>
  /** Trusts the offered fingerprint from now on. */
  onTrust: (fingerprint: string) => Promise<unknown>
  /** The session was withdrawn: the target can be another computer now, or gone. The caller reads it again. */
  onWithdrawn?: () => void
  /**
   * Uses this saved sign-in of the account here from now on, at the computer that the screen shows and no other, and
   * over SSH for this start command only. Null forgets the one in use. With it the person may choose a saved sign-in, or
   * save what they type. Omit it for an account that may not change the connection.
   */
  chooseSignIn?: (signInId: string | null, command: string) => Promise<unknown>
  /** Gives the files of the computer while a session that reaches them is open, and null otherwise. */
  onFiles?: (files: SessionFiles | null) => void
  /**
   * Remote Desktop: the computer whose shared folder shows there as a drive, as `sharedFolderOf` names it. Leave it out
   * where the page does not show that folder, or nobody finds again what the computer puts there.
   */
  sharedFolder?: string
  /** Connects as soon as the screen shows. Otherwise it waits for a click, as for a choice from an earlier visit. */
  connectAtOnce?: boolean
  /** Counts how often something beside the screen asked for a connection. Another number opens one, or its question. */
  connectRequest?: number
  /** Whether the linked virtual machine runs. A computer that Rebroid does not manage always counts as running. */
  machineRunning?: boolean
  /** The machine's icon key, for the stage. */
  icon?: string | null
  /** What else to offer while nothing is open, such as the machine's own console. */
  fallbackAction?: ConsolePlayerProps['fallbackAction']
  /** The choice between the screens of one machine, for the toolbar. */
  switcher?: ConsolePlayerProps['switcher']
  /** What the caller asks first, such as whether to connect beside a workflow. It comes before the screen's own. */
  prompt?: ConsolePlayerProps['prompt']
  /** What a linked machine that is off offers, such as Start. */
  blockActions?: ConsolePlayerProps['blockActions']
  automation?: ConsolePlayerProps['automation']
  automationHref?: ConsolePlayerProps['automationHref']
  onStopAutomation?: ConsolePlayerProps['onStopAutomation']
  /** The page that shows only the screen; omit it on that page itself. */
  viewerHref?: Route
  /** The caller's dialogs. */
  children?: ConsolePlayerProps['children']
}

/** What the mini-player decides. A caller whose console is docked already passes these on by itself. */
export type RemoteScreenPlace = Pick<ConsolePlayerProps, 'variant' | 'onPin' | 'onClosure'>
