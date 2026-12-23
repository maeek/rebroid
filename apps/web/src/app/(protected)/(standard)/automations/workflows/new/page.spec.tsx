import { isValidElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AutomationEditorPageEntry } from '@/features/automations/pages/automation-editor/page-entry'
import { NewWorkflowTypeEntry } from '@/features/automations/pages/automation-editor/type-entry'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { allPermissionIds } from '@/shared/permissions/permissions'
import CreateAutomationRoute from './page'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn(), loadFeatureFlags: vi.fn() }))
vi.mock('@/features/automations/pages/automation-editor/page-entry', () => ({ AutomationEditorPageEntry: () => null }))
vi.mock('@/features/automations/pages/automation-editor/type-entry', () => ({ NewWorkflowTypeEntry: () => null }))

const open = async (on: string[], query: Record<string, string | string[]> = {}) => {
  vi.mocked(loadFeatureFlags, { partial: true, deep: true }).mockResolvedValue({
    features: on.map(key => ({ key: key as 'feature.android', effective: true }))
  })
  const page: unknown = await CreateAutomationRoute({ searchParams: Promise.resolve(query) })
  if (!isValidElement(page)) throw new Error('Expected a page')
  return { type: page.type, props: page.props }
}
const both = ['feature.android', 'feature.virtual-machines']

const signIn = (permissions: PermissionMap, isPlatformAdmin = false) =>
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ permissions, isPlatformAdmin })

beforeEach(() => {
  vi.resetAllMocks()
  signIn({ 'virtual-machines:view': true })
})

it.each([
  { on: ['feature.android'], type: 'android' },
  { on: ['feature.virtual-machines'], type: 'virtual-machine' }
])('opens the editor at once while $type is the only type', async ({ on, type }) => {
  const editor = { type: AutomationEditorPageEntry, props: { newType: type } }
  expect(await open(on)).toEqual(editor)
  expect(await open(on, { type: 'docker' })).toEqual(editor)
})

it('asks for the type while there are several, and for one that is not offered', async () => {
  const chooser = { type: NewWorkflowTypeEntry, props: { types: ['android', 'virtual-machine'] } }
  expect(await open(both)).toEqual(chooser)
  expect(await open(both, { type: 'docker' })).toEqual(chooser)
  expect(await open(both, { type: ['android', 'virtual-machine'] })).toEqual(chooser)
  expect(await open(both, { type: 'virtual-machine' })).toEqual({
    type: AutomationEditorPageEntry,
    props: { newType: 'virtual-machine' }
  })
})

it('asks nothing of an account that cannot use virtual machines', async () => {
  signIn({ 'automations:manage': true })
  const editor = { type: AutomationEditorPageEntry, props: { newType: 'android' } }
  expect(await open(both)).toEqual(editor)
  expect(await open(both, { type: 'virtual-machine' })).toEqual(editor)
})

it('offers containers to administrators while Docker is on, whatever the groups grant', async () => {
  const all = [...both, 'feature.docker']
  const everything = Object.fromEntries(allPermissionIds.map(id => [id, true]))
  signIn(everything)
  expect(await open(all, { type: 'docker' })).toEqual({
    type: NewWorkflowTypeEntry,
    props: { types: ['android', 'virtual-machine'] }
  })
  signIn(everything, true)
  expect(await open(all)).toEqual({
    type: NewWorkflowTypeEntry,
    props: { types: ['android', 'docker', 'virtual-machine'] }
  })
  const editor = { type: AutomationEditorPageEntry, props: { newType: 'docker' } }
  expect(await open(all, { type: 'docker' })).toEqual(editor)
  expect(await open(['feature.docker'])).toEqual(editor)
  expect(await open(both, { type: 'docker' })).toEqual({
    type: NewWorkflowTypeEntry,
    props: { types: ['android', 'virtual-machine'] }
  })
})
