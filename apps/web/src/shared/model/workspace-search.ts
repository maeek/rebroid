import type { WorkspaceSearchCandidate, WorkspaceSearchItem } from '@/shared/contracts/workspace-search'

/** Thrown by a source that could read only part of its catalog: the search keeps what it has and says it is partial. */
export class IncompleteSearchError extends Error {
  constructor(readonly candidates: WorkspaceSearchCandidate[]) {
    super('Part of the catalog could not be read.')
  }
}

/** How well a name matches a lower case term: exactly, at its start, anywhere, or not at all, from 0 to 3. */
export const nameRank = (name: string, term: string) => {
  const folded = name.toLowerCase()
  if (folded === term) return 0
  if (folded.startsWith(term)) return 1
  return folded.includes(term) ? 2 : 3
}

export function searchWorkspaceCandidates(
  candidates: WorkspaceSearchCandidate[],
  query: string,
  { refine = false } = {}
): { items: WorkspaceSearchItem[]; refinement?: WorkspaceSearchCandidate[] } {
  const term = query.toLowerCase()
  const matches: { candidate: WorkspaceSearchCandidate; priority: number; detail: string }[] = []
  for (const candidate of candidates) {
    const id = candidate.id.toLowerCase()
    const priority = id === term ? 0 : nameRank(candidate.title, term)
    let detail = candidate.detail
    // Ids are random, so part of one says less than any part of a name.
    if (priority === 3) {
      const field = candidate.fields?.find(([, value]) => value?.toLowerCase().includes(term))
      if (field) detail = [candidate.state, ...field].filter(Boolean).join(' · ')
      else if (!id.includes(term)) continue
    }
    matches.push({ candidate, priority, detail })
  }
  matches.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.candidate.title.localeCompare(b.candidate.title) ||
      a.candidate.href.localeCompare(b.candidate.href)
  )
  const counts = new Map<string, number>()
  const items: WorkspaceSearchItem[] = []
  for (const {
    candidate: { area, title, href, artwork },
    detail
  } of matches) {
    const count = counts.get(area) ?? 0
    if (count < 8) {
      counts.set(area, count + 1)
      items.push({ area, title, href, detail, artwork })
    }
  }
  if (refine && matches.length <= 128) {
    const refinement = matches.map(match => match.candidate)
    if (new TextEncoder().encode(JSON.stringify(refinement)).length <= 64 * 1024) return { items, refinement }
  }
  return { items }
}
