import 'server-only'
import { z } from 'zod'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { parseRouteInput } from '@/server/http/route-input'
import { readUserDisplayNames } from '@/server/persistence/users-repository'
import { orchestratorJobsClient as client } from './client'
import type { JobDetails, Jobs } from '@/shared/contracts/jobs'

const namesOf = (jobs: readonly { startedByUserId: string | null }[]) =>
  readUserDisplayNames([...new Set(jobs.flatMap(({ startedByUserId }) => startedByUserId ?? []))])

const withStarter = <Value extends { startedByUserId: string | null }>(
  { startedByUserId, ...job }: Value,
  names: ReadonlyMap<string, string>
) => ({
  ...job,
  startedBy: startedByUserId === null ? null : { id: startedByUserId, name: names.get(startedByUserId) ?? null }
})

const listInput = z.object({ before: z.uuid().optional() })

/** What Rebroid does in the background, and a page of what ended. */
export const readJobs = async (requested: { before?: string }): Promise<Jobs> => {
  await requireActingAdmin('api')
  const { running, ended, hasMore } = await client.list(parseRouteInput(listInput, requested).before)
  const names = namesOf([...running, ...ended])
  return {
    running: running.map(job => withStarter(job, names)),
    ended: ended.map(job => withStarter(job, names)),
    hasMore
  }
}

const jobInput = z.object({ id: z.uuid() })

export const readJob = async (requested: { id: string }): Promise<JobDetails> => {
  await requireActingAdmin('api')
  const job = await client.get(parseRouteInput(jobInput, requested).id)
  return withStarter(job, namesOf([job]))
}
