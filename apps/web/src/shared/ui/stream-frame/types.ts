import type { Route } from 'next'

/** The screen of one container workspace, with its connection. The caller shows what the workspace itself is doing. */
export type WorkspaceScreenProps = {
  workspaceId: string
  name: string
  /** What the account may do, until a stream says. */
  canControl: boolean
  /** Whether the page reads the workspace as running. Without it the screen opens nothing. */
  running: boolean
  /** Where the screen has a window of its own. Omit it there. */
  fullPageHref?: Route
  /** The stream ended, with the orchestrator's reason or one of the browser's. The screen connects again by itself. */
  onEnded?: (reason: string) => void
}
