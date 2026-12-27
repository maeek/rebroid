import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { ViewerWindow } from '@/shared/ui/device-page/viewer-window'
import { VmConsolePage } from './vm-console-page'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not-found')
  })
}))
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string, values?: { name: string }) => `${key} ${values?.name ?? ''}`)
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn(), loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/orchestrator-page-read', () => ({ readOrchestratorPage: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/reads', () => ({ readMachine: vi.fn() }))

const params = Promise.resolve({ hostId: 'lab-1', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01' })
const detail = {
  host: {},
  machine: {
    hostId: 'lab-1',
    uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
    name: 'build',
    displayName: null,
    ownerUserId: 'ada'
  },
  console: {}
}

const signIn = (permissions: Record<string, boolean>, isPlatformAdmin = false, id = 'ada') =>
  vi.mocked(getCurrentUser).mockResolvedValue({ id, effectivePermissions: permissions, isPlatformAdmin } as never)

const collect = (node: unknown, found: ReactElement[] = []): ReactElement[] => {
  if (Array.isArray(node)) node.forEach(child => collect(child, found))
  else if (node && typeof node === 'object' && 'props' in node) {
    found.push(node as ReactElement)
    collect((node as ReactElement<{ children?: unknown }>).props.children, found)
  }
  return found
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(readOrchestratorPage).mockResolvedValue({ ok: true, data: detail as never })
})

describe('VmConsolePage', () => {
  it('is not found without the permission to open consoles', async () => {
    signIn({ 'virtual-machines:view': true })
    await expect(VmConsolePage({ params })).rejects.toThrow('not-found')
    expect(readOrchestratorPage).not.toHaveBeenCalled()
  })

  it('is not found while the feature is off', async () => {
    signIn({}, true)
    vi.mocked(requireFeature).mockRejectedValue(new Error('not-found'))
    await expect(VmConsolePage({ params })).rejects.toThrow('not-found')
  })

  it('is not found for a machine outside the account scope', async () => {
    signIn({}, true)
    vi.mocked(readOrchestratorPage).mockResolvedValue({ ok: false, failure: { kind: 'missing' } })
    await expect(VmConsolePage({ params })).rejects.toThrow('not-found')
  })

  it('shows an unavailable state when the orchestrator is down', async () => {
    signIn({}, true)
    vi.mocked(readOrchestratorPage).mockResolvedValue({ ok: false, failure: { kind: 'unavailable', requestId: 'r1' } })
    const elements = collect(await VmConsolePage({ params }))
    expect(elements.some(element => (element.props as { requestId?: string }).requestId === 'r1')).toBe(true)
  })

  it('shows the console of the machine in a window of its own and links administrators to the host', async () => {
    signIn({}, true)
    const elements = collect(await VmConsolePage({ params }))
    const console = elements.find(element => (element.props as { hostId?: string }).hostId === 'lab-1')
    expect(elements.find(({ type }) => type === ViewerWindow)?.props).toMatchObject({
      name: 'build',
      backHref: '/machines/vm/lab-1/6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
    })
    expect(console?.props).toMatchObject({
      uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
      hostHref: '/admin/virtual-machines/hosts/lab-1',
      initial: detail
    })
  })

  it('gives no host link to an account that is not an administrator', async () => {
    signIn({ 'virtual-machines:view': true, 'virtual-machines:open-console': true })
    const elements = collect(await VmConsolePage({ params }))
    const console = elements.find(element => (element.props as { hostId?: string }).hostId === 'lab-1')
    expect((console?.props as { hostHref?: string } | undefined)?.hostHref).toBeUndefined()
  })

  it('passes on the linked connections only while they are on and the account may use them', async () => {
    const connections = async () => {
      const elements = collect(await VmConsolePage({ params }))
      const console = elements.find(element => (element.props as { hostId?: string }).hostId === 'lab-1')
      return (console?.props as { connections?: unknown } | undefined)?.connections
    }
    signIn({}, true)
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [] } as never)
    expect(await connections()).toBeUndefined()
    vi.mocked(loadFeatureFlags).mockResolvedValue({
      features: [{ key: 'feature.remote-desktops', effective: true }]
    } as never)
    expect(await connections()).toEqual({ use: true, manage: true, typeAddress: true })
    signIn({ 'virtual-machines:view': true, 'virtual-machines:open-console': true })
    expect(await connections()).toBeUndefined()
  })

  describe('links to the workflow runs of the machine', () => {
    const workflowsHref = async () => {
      const elements = collect(await VmConsolePage({ params }))
      const console = elements.find(element => (element.props as { hostId?: string }).hostId === 'lab-1')
      return (console?.props as { workflowsHref?: string } | undefined)?.workflowsHref
    }
    const runs = '/machines/vm/lab-1/6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01/workflows'
    const permissions = {
      'virtual-machines:view': true,
      'virtual-machines:open-console': true,
      'automations:run': true
    }

    beforeEach(() =>
      vi
        .mocked(loadFeatureFlags)
        .mockResolvedValue({ features: [{ key: 'feature.workflows', effective: true }] } as never)
    )

    it('for its owner', async () => {
      signIn(permissions)
      expect(await workflowsHref()).toBe(runs)
      signIn(permissions, true)
      expect(await workflowsHref()).toBe(runs)
    })

    it('not for an administrator who looks at the machine of someone else', async () => {
      signIn(permissions, true, 'grace')
      expect(await workflowsHref()).toBeUndefined()
    })

    it('not without the permission to run workflows, or while they are off', async () => {
      signIn({ ...permissions, 'automations:run': false })
      expect(await workflowsHref()).toBeUndefined()
      signIn(permissions)
      vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [] } as never)
      expect(await workflowsHref()).toBeUndefined()
    })
  })
})
