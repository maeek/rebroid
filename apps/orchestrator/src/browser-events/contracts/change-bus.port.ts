/** What a browser can be told to read again. `run:<id>` is one workflow run, `runs` the lists of them. */
export type ChangeTopic =
  'devices' | 'features' | 'restore' | 'runs' | `run:${string}`;

export type ChangeListener = (
  topic: ChangeTopic,
  ownerUserId: string | null,
) => void;

/**
 * Says that something changed, never what: the browser reads it again, and
 * that read decides what the account may see. Publish after the change is
 * saved.
 */
export interface ChangeBus {
  /** Reaches the owner and administrators, or everyone without an owner. Never throws. */
  publish(topic: ChangeTopic, ownerUserId?: string | null): void;
  /** Returns what removes the listener. */
  subscribe(listener: ChangeListener): () => void;
}

export const CHANGE_BUS = Symbol('CHANGE_BUS');
