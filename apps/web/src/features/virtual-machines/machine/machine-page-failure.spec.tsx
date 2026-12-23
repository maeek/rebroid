import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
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
const away = { ...host, available: false }
const other = { ...host, hostId: 'other' }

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

it('reads the machine again when its host is back, once for each return', async () => {
  const queryClient = client()
  await report(queryClient, away, other)
  open(queryClient)
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
  await report(queryClient, away, { ...other, stale: true })
  await report(queryClient, away, other)
  expect(refresh).not.toHaveBeenCalled()
  await report(queryClient, host, other)
  expect(refresh).toHaveBeenCalledOnce()
  await report(queryClient, { ...host, refreshedAt: '2026-12-09T12:00:00Z' }, other)
  expect(refresh).toHaveBeenCalledOnce()
  await report(queryClient, { ...host, stale: true }, other)
  await report(queryClient, host, other)
  expect(refresh).toHaveBeenCalledTimes(2)
})

it('reads the machine again when the first report after a full load says that the host is back', async () => {
  const queryClient = client()
  open(queryClient)
  expect(refresh).not.toHaveBeenCalled()
  await report(queryClient, host)
  expect(refresh).toHaveBeenCalledOnce()
})

it('does not repeat a read that failed while the host is there', async () => {
  const queryClient = client()
  await report(queryClient, host)
  open(queryClient)
  expect(refresh).not.toHaveBeenCalled()
})
