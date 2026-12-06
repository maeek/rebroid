import type { WorkspaceSearchCandidate, WorkspaceSearchItem } from '@/shared/contracts/workspace-search'

export function searchWorkspaceCandidates(
  candidates: WorkspaceSearchCandidate[],
  query: string,
  { refine = false } = {}
): { items: WorkspaceSearchItem[]; refinement?: WorkspaceSearchCandidate[] } {
  const term = query.toLowerCase()
  const matches: { candidate: WorkspaceSearchCandidate; priority: number; detail: string }[] = []
  for (const candidate of candidates) {
    const title = candidate.title.toLowerCase()
    const id = candidate.id.toLowerCase()
    let priority = 3
    let detail = candidate.detail
    if (title === term || id === term) priority = 0
    else if (title.startsWith(term) || id.startsWith(term)) priority = 1
    else if (title.includes(term) || id.includes(term)) priority = 2
    else {
      const field = candidate.fields?.find(([, value]) => value?.toLowerCase().includes(term))
      if (!field) continue
      detail = `${field[0]} · ${field[1]}`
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
