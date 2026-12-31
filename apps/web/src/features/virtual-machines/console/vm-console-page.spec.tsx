import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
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
  })
})
