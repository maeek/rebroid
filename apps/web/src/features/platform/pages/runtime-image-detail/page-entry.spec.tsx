import { render, screen } from '@testing-library/react'
import { getSortedRoutes } from 'next/dist/shared/lib/router/utils'
import { getRouteMatcher } from 'next/dist/shared/lib/router/utils/route-matcher'
import { getRouteRegex } from 'next/dist/shared/lib/router/utils/route-regex'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { appPages } from '@/shared/navigation/pages'
import { RuntimeImageFrameEntry } from './page-entry'

const remoteHostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: vi.fn()
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ readWhileOn: vi.fn(), requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/platform/client', () => ({ orchestratorPlatformClient: { getPlatformImage: vi.fn() } }))
vi.mock('../docker-host-name.server', () => ({ readDockerHostName: vi.fn(async () => null) }))

const getImage = vi.mocked(orchestratorPlatformClient.getPlatformImage)
const open = async (hostId: string, id: string) => render(await RuntimeImageFrameEntry({ hostId, id, children: null }))

/** The page Next picks for an address: the first that matches, with fixed segments before parameters. */
const pageAt = (pathname: string) => {
  for (const page of getSortedRoutes(appPages.map(({ path }) => path))) {
    const params = getRouteMatcher(getRouteRegex(page))(pathname)
    if (params) return { page, params }
  }
  return null
}

beforeEach(() => getImage.mockReset())

describe('the image page', () => {
  it('leaves the addresses of the image builder to the builder', () => {
    expect(pageAt('/admin/docker/images/build')?.page).toBe('/admin/docker/images/build')
    expect(pageAt('/admin/docker/images/build/custom')?.page).toBe('/admin/docker/images/build/custom')
    expect(pageAt('/admin/docker/images/local/custom')).toEqual({
      page: '/admin/docker/images/[hostId]/[id]',
      params: { hostId: 'local', id: 'custom' }
    })
  })

  it.each(['build', 'lab', 'LOCAL', `${remoteHostId}0`])(
    'has no image of the host %s and asks for none',
    async hostId => {
      await open(hostId, 'image-1')

      expect(screen.getByRole('heading', { name: 'Image not found' })).toBeVisible()
      expect(getImage).not.toHaveBeenCalled()
    }
  )

  it('says that the image is unavailable while its host does not answer', async () => {
    getImage.mockRejectedValueOnce(
      new OrchestratorRequestError('This host does not answer.', 503, 'ref-1', { code: 'host_unavailable' })
    )
    await open(remoteHostId, 'image-1')

    expect(getImage).toHaveBeenCalledExactlyOnceWith(remoteHostId, 'image-1')
    expect(screen.getByRole('alert')).toHaveTextContent('Image details unavailable')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })
})
