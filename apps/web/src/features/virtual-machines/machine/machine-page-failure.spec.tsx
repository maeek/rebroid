import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { applyStreamEvent } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { previewDetail } from '../admin/raw-machines-preview'
import { MachinePageFailure } from './machine-page-client'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh, prefetch: vi.fn() })
}))

const host = { ...previewDetail.host, available: true, stale: false }

const client = () => new QueryClient()
const report = (queryClient: QueryClient, ...hosts: HostReadStatus[]) =>
  act(async () => {
    applyStreamEvent(queryClient, { kind: 'snapshot', hosts, machines: [], consoles: [] })
    // The cache tells its readers in a task of its own.
    await new Promise(resolve => setTimeout(resolve))
  })
const open = (queryClient: QueryClient) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MachinePageFailure hostId={host.hostId} />
    </QueryClientProvider>
  )

beforeEach(() => refresh.mockClear())

it('reads the machine again when the first report after a full load says that the host is back', async () => {
  const queryClient = client()
  open(queryClient)
  expect(refresh).not.toHaveBeenCalled()
  await report(queryClient, host)
  expect(refresh).toHaveBeenCalledOnce()
})
