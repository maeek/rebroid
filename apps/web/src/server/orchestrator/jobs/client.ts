import { jobDetailsSchema, jobsSchema, jobStarterHeader } from '@rebroid/core/contracts/jobs'
import { encodePathSegment } from '../path-segment'
import { request } from '../request'

const root = '/platform/jobs'

export const orchestratorJobsClient = {
  list: (before?: string) =>
    request(before ? `${root}?${new URLSearchParams({ before })}` : root, undefined, jobsSchema),
  get: (id: string) => request(`${root}/${encodePathSegment(id)}`, undefined, jobDetailsSchema)
}

/** Tells the orchestrator which account starts a job, so that the job can say so. */
export const startedBy = (userId: string | undefined): Record<string, string> | undefined =>
  userId ? { [jobStarterHeader]: userId } : undefined
