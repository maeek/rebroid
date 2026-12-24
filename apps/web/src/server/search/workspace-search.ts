import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { IncompleteSearchError, searchWorkspaceCandidates } from '@/shared/model/workspace-search'
import { searchText } from './source'
import { workspaceSearchSources } from './sources'
import type { WorkspaceSearchCandidate, WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'

/** Keeps fulfilled candidates; forbidden or missing sources are empty, other failures make the result partial. */
const settleCandidates = async (reads: Promise<WorkspaceSearchCandidate[]>[]) => {
  let partial = false
  const settled = await Promise.allSettled(reads)
  const candidates = settled.flatMap(result => {
    if (result.status === 'fulfilled') return result.value
    const error: unknown = result.reason
    if (error instanceof PublicActionError || error instanceof OrchestratorRequestError) {
      if (error.status === 401) throw error
      if (error.status === 403 || error.status === 404) return []
    }
    partial = true
    return error instanceof IncompleteSearchError ? error.candidates : []
  })
  return { candidates, partial }
}

/** Searches the machines, APKs and workflows the user may see, for the workspace search menu. */
export async function searchWorkspace(params: URLSearchParams): Promise<WorkspaceSearchResponse> {
  const user = await getCurrentUserContext('api')
  const term = params.get('q')?.trim() ?? ''
  if (term.length > 200)
    throw new PublicActionError('Search supports up to 200 characters.', {
      code: 'validation',
      status: 400,
      messageKey: 'shell.search.server.tooLong'
    })
  if (!term) return { items: [], partial: false }
  const text = await searchText()

  const exclude = params.get('exclude')
  const sources = workspaceSearchSources.filter(({ area, allowed }) => area !== exclude && allowed(user))
  // The sources share this read. A later one could succeed after they left devices out, and hide that.
  const flags = sources.length ? loadFeatureFlags() : null
  const settled = await settleCandidates(sources.map(({ read }) => read(user, text)))
  const partial = settled.partial || (flags !== null && !(await flags))
  return {
    ...searchWorkspaceCandidates(settled.candidates, term, { refine: !partial && params.get('refine') === '1' }),
    partial
  }
}
