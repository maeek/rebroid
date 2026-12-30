/** What a browser can be told to read again. `run:<id>` is one workflow run, `runs` the lists of them. */
export type ChangeTopic =
  | 'alerts'
  | 'devices'
  | 'features'
  | 'jobs'
  | 'restore'
  | 'runs'
  | `run:${string}`;

/** Who hears of a change: everyone, or administrators and the owner of what changed, if it has one. */
export type ChangeReach = 'everyone' | { ownerUserId: string | null };

export type ChangeListener = (topic: ChangeTopic, reach: ChangeReach) => void;

/**
 * Says that something changed, never what: the browser reads it again, and
 * that read decides what the account may see. Publish after the change is
 * saved.
 */
export interface ChangeBus {
  /** Never throws. */
  publish(topic: ChangeTopic, reach: ChangeReach): void;
  /** Returns what removes the listener. */
  subscribe(listener: ChangeListener): () => void;
}

export const CHANGE_BUS = Symbol('CHANGE_BUS');
