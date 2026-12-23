import type { ConsoleCloseReason } from '../../../console-sessions/console-close-reasons';

/**
 * Something bound to one run of a machine that is not a viewer session (the
 * automation console's connection). The session service ends it on the same
 * events that end viewer sessions.
 */
export interface ConsoleRunWatch {
  hostId: string;
  uuid: string;
  /** The libvirt domain id of the run; null until the watcher knows which run it is bound to. */
  runId: number | null;
  end(reason: ConsoleCloseReason): void;
}
