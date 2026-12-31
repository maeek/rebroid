import { isValidElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AutomationEditorPageEntry } from '@/features/automations/pages/automation-editor/page-entry'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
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

it('asks nothing of an account that cannot use virtual machines', async () => {
  signIn({ 'automations:manage': true })
  const editor = { type: AutomationEditorPageEntry, props: { newType: 'android' } }
  expect(await open(both)).toEqual(editor)
  expect(await open(both, { type: 'virtual-machine' })).toEqual(editor)
})
