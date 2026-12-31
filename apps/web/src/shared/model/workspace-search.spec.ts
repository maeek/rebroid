import { expect, it } from 'vitest'
import { pagePath } from '@/shared/navigation/path'
import { searchWorkspaceCandidates } from './workspace-search'
import type { WorkspaceSearchCandidate } from '@/shared/contracts/workspace-search'

const workflow = (id: number): WorkspaceSearchCandidate => ({
  id: 'w' + id,
  area: 'Workflows',
  title: 'Scanner workflow ' + id,
  detail: 'Ready',
  href: pagePath('/automations/workflows/[id]', { id: String(id) }),
  fields: [['Tag', 'scanner-' + id]]
})

it('keeps the state in front of a matched field', () => {
  const machine: WorkspaceSearchCandidate = {
    ...workflow(1),
    title: 'Build server',
    detail: 'Running · Lab',
    state: 'Running',
    fields: [['Operating system', 'Ubuntu']]
  }
  expect(searchWorkspaceCandidates([machine], 'build').items[0]?.detail).toBe('Running · Lab')
  expect(searchWorkspaceCandidates([machine], 'ubuntu').items[0]?.detail).toBe('Running · Operating system · Ubuntu')
})
