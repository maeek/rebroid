import type {
  AlertKind,
  AlertReason,
} from '@rebroid/core/contracts/alert-values';

/** A list the owning modules add their sources to when they are constructed. */
export const ALERT_SOURCES = Symbol('ALERT_SOURCES');

/** The numbers of the rules that are on, by kind. A kind that is off is missing. */
export type AlertLimits = ReadonlyMap<
  AlertKind,
  { limit: number | null; minutes: number | null }
>;

/** What tells one alert from another: only one of each is open. */
export interface AlertSubject {
  kind: AlertKind;
  hostId: string;
  /** A disk or a container. Null when it is about the host itself. */
  target: string | null;
}

export interface AlertFinding extends AlertSubject {
  /** Null for the host Rebroid runs on. */
  hostName: string | null;
  targetId?: string;
  reason?: AlertReason;
  value?: number;
}

/** What one look found. */
export interface AlertCheck {
  /** What is wrong now and has been for as long as its rule says. */
  found: AlertFinding[];
  /**
   * Why an open alert that is not among `found` ends: it is fine again, or what
   * it was about is gone, which nobody is told. Null keeps it open, such as
   * while its host does not answer.
   */
  endOf(open: AlertSubject): 'recovered' | 'gone' | null;
}

/** A module that watches something. */
export interface AlertSource {
  readonly kinds: readonly AlertKind[];
  /** Called once a minute with the rules that are on. */
  check(limits: AlertLimits, now: Date): Promise<AlertCheck>;
}
