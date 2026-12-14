/**
 * Start-up time limits for a display stream, shared by the viewer and the
 * sidecar so each layer gives up in order: the sidecar stops waiting for
 * Android to boot first, its capture start-up retries then have the cold
 * bootstrap window, and the viewer gives up last.
 */

/** How long the sidecar holds a new capture while Android finishes booting. */
export const displayBootWaitMs = 150_000;

/** How long a viewer keeps retrying quietly before its first frame. */
export const viewerStartupBudgetMs = 180_000;
