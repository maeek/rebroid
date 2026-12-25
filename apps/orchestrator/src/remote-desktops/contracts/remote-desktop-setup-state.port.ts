export const REMOTE_DESKTOP_SETUP_STATE = Symbol('REMOTE_DESKTOP_SETUP_STATE');

/** How many remote desktops people have saved, for the setup-screen restore check. */
export interface RemoteDesktopSetupStatePort {
  count(): Promise<number>;
}
