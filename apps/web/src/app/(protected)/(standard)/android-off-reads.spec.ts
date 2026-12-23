import type { ReactElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AllRunsPageEntry } from '@/features/automations/pages/active-workflow-runs/all-runs-page-entry'
import { loadActiveWorkflowRuns } from '@/features/automations/pages/active-workflow-runs/page-data.server'
import { loadWorkflowEditor } from '@/features/automations/pages/automation-editor/page-data.server'
import { loadAutomationTracesPageData } from '@/features/automations/pages/automation-traces/page-data.server'
import { loadAutomationTriggersPageData } from '@/features/automations/pages/automation-triggers/page-data.server'
import { loadAutomationsListPageData } from '@/features/automations/pages/automations-list/page-data.server'
import { WebhookEditorPageEntry } from '@/features/automations/pages/webhooks/page-entry'
import { loadFirewallPageData } from '@/features/platform/pages/firewall/page-data.server'
import { getCurrentUser } from '@/server/auth/authorization'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { readWorkflowRunTargets } from '@/server/orchestrator/automations/run-targets'
import {
  listExternalWorkflowDevices,
  listWorkflowMachines
} from '@/server/orchestrator/automations/workflow-device-options'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { getOrchestratorPageHealth } from '@/server/orchestrator/orchestrator-page-read'
import { readApplicationNames } from '@/server/orchestrator/platform/container-application-names'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import { readDeviceShortcutOptions, readShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

vi.mock('next/server', () => ({ connection: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/auth/user-queries', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/auth/user-queries')>()),
  listUsernamesById: () => Promise.resolve(new Map())
}))
vi.mock('@/server/observability/request-id', () => ({
  getRequestId: () => Promise.resolve('request'),
  normalizeRequestId: (id: string) => id
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: {
    get: vi.fn(),
    listActiveRuns: vi.fn(),
    listCommands: () => Promise.resolve([]),
    listGrid: vi.fn(),
    listOptions: vi.fn(),
    listRunHistory: () => Promise.resolve([]),
    listRunnableOptions: vi.fn(),
    listTriggers: () => Promise.resolve([]),
    listTriggersGrid: vi.fn(),
    searchRunHistory: vi.fn()
  }
}))
vi.mock('@/server/orchestrator/automations/webhook-client', () => ({
  webhookClient: {
    deliveries: () => Promise.resolve([]),
    get: () => Promise.resolve({ id: 'webhook' }),
    list: () => Promise.resolve([]),
    workflowDeliveries: () => Promise.resolve([])
  }
}))
vi.mock('@/server/orchestrator/get-server-ui-settings', () => ({ getRequiredServerOrchestratorUiSettings: vi.fn() }))
vi.mock('@/server/orchestrator/orchestrator-page-read', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/orchestrator-page-read')>()),
  getOrchestratorPageHealth: vi.fn()
}))
vi.mock('@/server/orchestrator/scheduled-tasks/workflow-history-retention', () => ({
  loadWorkflowHistoryRetention: () => Promise.resolve(null)
}))
vi.mock('@/server/orchestrator/settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: () => Promise.resolve({ hosts: [], machines: [] }) }
}))
vi.mock('@/server/persistence/workflow-shortcuts-repository', () => ({ listShortcuts: vi.fn() }))

const user = {
  ownerUserId: 'owner',
  isPlatformAdmin: true,
  permissions: {
    'applications:create': true,
    'automations:manage': true,
    'automations:run': true,
    'devices:use-external': true
  },
  quotas: {}
} as Parameters<typeof listWorkflowMachines>[0]
const run = { id: 'run', automationId: 'workflow', targetDeviceId: 'device', targetKind: 'external', status: 'running' }

/** The orchestrator with Android and Docker off, although the engine runs: it refuses the routes of both. */
const refusedRequests = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('EXTERNAL_ADB_BROKER_SECRET', 'test')
  vi.stubGlobal('fetch', refusedRequests)
  refusedRequests.mockImplementation(() =>
    Promise.resolve(Response.json({ code: 'feature_disabled', message: 'Android is off.' }, { status: 409 }))
  )
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [
      { key: 'feature.virtual-machines', effective: true },
      { key: 'feature.workflows', effective: true },
      { key: 'feature.docker', effective: false },
      { key: 'feature.android', effective: false },
      { key: 'feature.external-devices', effective: false }
    ]
  })
  vi.mocked(orchestratorSettingsClient.getFeatures, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.firewall', effective: true }]
  })
  vi.mocked(getRequiredServerOrchestratorUiSettings).mockResolvedValue(defaultOrchestratorUiSettings)
  vi.mocked(getCurrentUser, { partial: true }).mockResolvedValue({
    id: user.ownerUserId,
    isPlatformAdmin: true,
    effectivePermissions: user.permissions
  })
  vi.mocked(getOrchestratorPageHealth, { partial: true, deep: true }).mockResolvedValue({
    services: { orchestrator: { ok: true } }
  })
  const automations = vi.mocked(orchestratorAutomationsClient)
  automations.get.mockResolvedValue({ id: 'workflow', name: 'Nightly check' } as never)
  automations.listActiveRuns.mockResolvedValue([run] as never)
  automations.listGrid.mockResolvedValue({ items: [] } as never)
  automations.listOptions.mockResolvedValue([])
  automations.listRunnableOptions.mockResolvedValue([])
  automations.listTriggersGrid.mockResolvedValue({ items: [] } as never)
  automations.searchRunHistory.mockResolvedValue({ items: [run], total: 1 } as never)
  vi.mocked(listShortcuts).mockReturnValue([
    { id: 'shortcut', kind: 'device', target: { kind: 'managed', targetDeviceId: 'device' } } as never
  ])
})

const runsPage = async () => {
  const boundary = (await AllRunsPageEntry({ searchParams: Promise.resolve({}) })) as ReactElement<unknown>
  const page = (await (boundary.type as (props: unknown) => Promise<ReactElement>)(boundary.props)) as ReactElement
  return page.props
}

const webhookEditor = async () => {
  const page = (await WebhookEditorPageEntry({ params: Promise.resolve({ id: 'webhook' }) })) as ReactElement
  return page.props
}

it.each<[string, () => Promise<unknown>, unknown]>([
  ['workflow device names', () => listWorkflowMachines(user), []],
  ['device list', () => listVisibleApplications(), []],
  ['Docker device names', readApplicationNames, new Map()],
  ['sidebar shortcuts', () => readShortcuts('all'), []],
  ['device shortcut options', () => readDeviceShortcutOptions('all'), []],
  [
    'device page shortcut options',
    () => readShortcutOptions('managed'),
    expect.objectContaining({ targets: [], missing: {} })
  ],
  ['workflow shortcut options', () => readWorkflowRunTargets(), expect.objectContaining({ targets: [] })],
  [
    'run search',
    () => searchWorkflowRunHistory(user, undefined, { q: 'phone' }),
    expect.objectContaining({ total: 1 })
  ],
  ['runs page', runsPage, expect.objectContaining({ targets: [], runs: [run] })],
  ['active runs page', loadActiveWorkflowRuns, { runs: [run], targets: [] }],
  ['workflow runs page', () => loadAutomationTracesPageData('workflow'), expect.objectContaining({ runs: [run] })],
  ['workflows page', () => loadAutomationsListPageData({}), expect.objectContaining({ ok: true })],
  [
    'workflow editor',
    () => loadWorkflowEditor('workflow'),
    expect.objectContaining({ data: expect.objectContaining({ starts: expect.objectContaining({ ok: true }) }) })
  ],
  [
    'webhook editor',
    webhookEditor,
    expect.objectContaining({ enabled: true, machines: [], choices: expect.objectContaining({ targets: [] }) })
  ],
  [
    'firewall page',
    () => loadFirewallPageData({ services: { docker: { ok: true } } } as OrchestratorHealth),
    expect.objectContaining({ initialApplications: [], container: undefined, policyFailure: undefined })
  ],
  [
    'schedules page',
    () => loadAutomationTriggersPageData({}),
    expect.objectContaining({ ok: true, data: expect.objectContaining({ canCreateApp: false }) })
  ]
])('reads %s without a refused request while Android and Docker are off', async (_name, read, expected) => {
  expect(await read()).toEqual(expected)
  expect(refusedRequests).not.toHaveBeenCalled()
})

it('opens the webhook editor without asking for workflows while they are off', async () => {
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({ features: [] })
  expect(await webhookEditor()).toMatchObject({ endpoint: { id: 'webhook' }, enabled: false, workflows: [] })
  expect(orchestratorAutomationsClient.listOptions).not.toHaveBeenCalled()
})

it.each([
  ['the public API', () => listApplicationGallery(user)],
  ['workflow authorisation', () => listExternalWorkflowDevices(user, true)]
])('keeps the refusal for %s', async (_name, read) => {
  await expect(read()).rejects.toMatchObject({ status: 409, details: { code: 'feature_disabled' } })
})

it('still fails when Android is on and the device list cannot be read', async () => {
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.android', effective: true }]
  })
  refusedRequests.mockImplementation(() => Promise.resolve(Response.json({}, { status: 503 })))
  await expect(listWorkflowMachines(user)).rejects.toMatchObject({ status: 503 })
})
