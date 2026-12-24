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

it('ranks the exact name first, then the start of a name, then the rest, and never by part of an id', () => {
  const named = (id: string, title: string): WorkspaceSearchCandidate => ({ ...workflow(1), id, title, fields: [] })
  const titles = searchWorkspaceCandidates(
    [named('ab12', 'Zulu'), named('c1', 'Lab'), named('c2', 'Abacus'), named('c3', 'AB')],
    'ab'
  ).items.map(item => item.title)
  expect(titles).toEqual(['AB', 'Abacus', 'Lab', 'Zulu'])
  expect(searchWorkspaceCandidates([named('c1', 'ab12 copy'), named('ab12', 'Zulu')], 'ab12').items[0]?.title).toBe(
    'Zulu'
  )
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

it('names the matched field even when the random id contains the term as well', () => {
  const machine: WorkspaceSearchCandidate = { ...workflow(1), id: '3fed', fields: [['Operating system', 'Fedora']] }
  expect(searchWorkspaceCandidates([machine], 'fed').items[0]?.detail).toBe('Operating system · Fedora')
})
