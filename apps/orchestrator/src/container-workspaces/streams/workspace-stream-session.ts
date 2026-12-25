import {
  type WorkspaceStreamEndReason,
  workspaceStreamEndReasons,
} from '@rebroid/core/contracts/container-workspace-values';
import type {
  WorkspaceStream,
  WorkspaceStreamRights,
} from '@rebroid/core/contracts/container-workspace-streams';
import type {
  ConsoleSession,
  ConsoleSessionData,
} from '../../console-sessions/console-session.store';
import type { Caller } from '../scope/caller';

/** One run of a workspace's container. */
export interface WorkspaceRun {
  containerId: string;
  startedAt: string | null;
  /** What this run allows, whatever the rights of the account. */
  offers: WorkspaceStream['offers'];
}

/** What a ticket was given for. Its id is the ticket's digest. */
export interface StreamSessionData extends ConsoleSessionData, WorkspaceRun {
  readonly workspaceId: string;
  /** Whose workspaces the user may see. */
  readonly scope: Caller['scope'];
  readonly accountSessionId: string;
  readonly rights: WorkspaceStreamRights;
  /** The only origin whose page may open the stream. */
  readonly streamOrigin: string;
  /** Aborts with the close reason when the stream has ended or its ticket no longer counts. */
  readonly ended: AbortController;
  /** How many requests wait to hear of the end. */
  followers: number;
}

export type StreamSession = ConsoleSession<StreamSessionData>;

/** Why a session ended, for its viewer. */
export const endReasonOf = ({
  reason,
}: AbortSignal): WorkspaceStreamEndReason =>
  workspaceStreamEndReasons.find((known) => known === reason) ?? 'closed';
