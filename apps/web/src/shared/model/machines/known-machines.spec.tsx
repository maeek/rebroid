import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { pollingQueryKey } from '@/hooks/use-polling-query'
import { recentAppsQueryName } from '@/shared/model/recent-apps/recent-apps'
import { containerWorkspaceListQueryKey } from './container-workspace'
import {
  useKnownAndroidDevice,
  useKnownContainer,
  useKnownExternalDevice,
  useKnownRemoteDesktop,
  useKnownVirtualMachine
} from './known-machines'
import { seenMachinesName } from './seen-machines'

const known = <Found,>(find: () => Found, fill: (client: QueryClient) => void) => {
  const client = new QueryClient()
  fill(client)
  return renderHook(find, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  })
}
const sidebar = (entry: object) => (client: QueryClient) =>
  client.setQueryData(pollingQueryKey(recentAppsQueryName), [{ id: 'other', name: 'Other' }, entry])
const machinesPage = (lists: object) => (client: QueryClient) =>
  client.setQueryData(['seen', seenMachinesName, ''], lists)

it('finds each kind of machine on the Machines page that was open before', () => {
  const lists = machinesPage({
    managed: { apps: [{ id: 'a', name: 'Phone', status: 'stopped' }] },
    external: { external: { devices: [{ id: 'e', name: 'S25', connection: { state: 'offline' } }] } },
    virtualMachines: {
      list: { machines: [{ hostId: 'h', uuid: 'u', name: 'build' }], hosts: [{ hostId: 'h', name: 'lab' }] }
    },
    containerWorkspaces: { list: { workspaces: [{ id: 'c', name: 'Browser', state: 'running', stopsAt: null }] } },
    remoteDesktops: { list: { remoteDesktops: [{ id: 'r', name: 'Office' }] } }
  })
  expect(known(() => useKnownAndroidDevice('a'), lists).result.current).toMatchObject({ name: 'Phone' })
  expect(known(() => useKnownExternalDevice('e'), lists).result.current).toMatchObject({
    name: 'S25',
    state: 'offline'
  })
  expect(known(() => useKnownVirtualMachine('h', 'u'), lists).result.current).toMatchObject({
    machine: { name: 'build' },
    host: { name: 'lab' }
  })
  expect(known(() => useKnownContainer('c'), lists).result.current).toMatchObject({
    target: { name: 'Browser' },
    condition: 'running'
  })
  expect(known(() => useKnownRemoteDesktop('r'), lists).result.current).toMatchObject({ name: 'Office' })
  expect(known(() => useKnownRemoteDesktop('gone'), lists).result.current).toBeUndefined()
})

it('finds in the sidebar what no list has', () => {
  const device = { id: 'a', name: 'Phone', status: 'provisioning', statusKey: 'image_pulling' }
  expect(known(() => useKnownAndroidDevice('a'), sidebar(device)).result.current).toEqual({
    id: 'a',
    name: 'Phone',
    icon: null,
    status: 'provisioning',
    lifecycleStage: 'image_pulling'
  })
  const external = { id: 'e', name: 'S25', external: { state: 'ready', transport: 'tcp' } }
  expect(known(() => useKnownExternalDevice('e'), sidebar(external)).result.current).toEqual({
    name: 'S25',
    state: 'ready'
  })
  // An external device is no device that Rebroid runs.
  expect(known(() => useKnownAndroidDevice('e'), sidebar(external)).result.current).toBeUndefined()
  const container = {
    id: 'container:c',
    workspace: { condition: 'stopped' },
    machine: { kind: 'container', target: { id: 'c', name: 'Browser' } }
  }
  expect(known(() => useKnownContainer('c'), sidebar(container)).result.current).toEqual({
    target: { id: 'c', name: 'Browser' },
    condition: 'stopped'
  })
})

it('keeps its answer while the page loads', () => {
  let client: QueryClient | undefined
  const list = (state: string) => ({ workspaces: [{ id: 'c', name: 'Browser', state, stopsAt: null }] })
  const { result, rerender } = known(
    () => useKnownContainer('c'),
    created => {
      client = created
      created.setQueryData(containerWorkspaceListQueryKey, list('running'))
    }
  )
  client?.setQueryData(containerWorkspaceListQueryKey, list('stopped'))
  rerender()
  expect(result.current?.condition).toBe('running')
})
