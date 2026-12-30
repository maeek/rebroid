import type { Job as OrchestratorJob, JobDetails as OrchestratorJobDetails } from '@rebroid/core/contracts/jobs'

export type { JobLine } from '@rebroid/core/contracts/jobs'

type WithStarter<Value extends OrchestratorJob> = Omit<Value, 'startedByUserId'> & {
  /** Who started it. Null when Rebroid did, or when nobody noted who. */
  startedBy: { id: string; name: string | null } | null
}

/** Something that Rebroid does in the background. Only administrators see these. */
export type Job = WithStarter<OrchestratorJob>
export type JobDetails = WithStarter<OrchestratorJobDetails>
export type Jobs = { running: Job[]; ended: Job[]; hasMore: boolean }
