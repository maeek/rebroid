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

it('preserves ranking, matched field descriptions and records beyond the eight displayed per area', () => {
  const all = Array.from({ length: 20 }, (_, i) => workflow(i))
  const prefix = searchWorkspaceCandidates(all, 's', { refine: true })
  expect(prefix.items).toHaveLength(8)
  expect(prefix.refinement).toHaveLength(20)
  for (const term of ['ScAnNeR', 'scanner-19', 'scanner workflow 1']) {
    expect(searchWorkspaceCandidates(prefix.refinement!, term)).toEqual(searchWorkspaceCandidates(all, term))
  }
  expect(searchWorkspaceCandidates(all, 'scanner-19').items[0]?.detail).toBe('Tag · scanner-19')
})

it('only provides complete, bounded refinement sets when requested', () => {
  const many = Array.from({ length: 129 }, (_, i) => workflow(i))
  expect(searchWorkspaceCandidates(many, 's', { refine: true }).refinement).toBeUndefined()
  expect(searchWorkspaceCandidates([workflow(1)], 's').refinement).toBeUndefined()
  expect(
    searchWorkspaceCandidates([{ ...workflow(1), title: 'Scanner' + '字'.repeat(24000) }], 's', { refine: true })
      .refinement
  ).toBeUndefined()
  expect(searchWorkspaceCandidates(many, 'absent', { refine: true }).refinement).toEqual([])
})
