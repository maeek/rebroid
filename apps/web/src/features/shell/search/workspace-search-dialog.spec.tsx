import { createRef, type ComponentProps } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { pagePath } from '@/shared/navigation/path'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { WorkspaceSearchContent } from './workspace-search-dialog'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { WorkspaceSearchItem, WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'
import type { LocalSearchItem, SearchScope } from '@/shared/ui/workspace-search/search-context'

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    onNavigate,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean; onNavigate: (event: { preventDefault: () => void }) => void }) => (
    <a
      {...props}
      href={href}
      onClick={event => {
        event.preventDefault()
        onNavigate(event)
      }}
    >
      {children}
    </a>
  )
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const virtualMachine = (title: string, uuid: string, detail = 'Running · Lab'): WorkspaceSearchItem => ({
  area: 'Virtual machines',
  title,
  detail,
  href: virtualMachineHref('lab', uuid),
  artwork: virtualMachineSearchArtwork('ubuntu')
})
const page = (title: string, href: LocalSearchItem['href']): LocalSearchItem => ({
  key: href!,
  title,
  detail: '',
  navigation: 'page',
  href
})
const pages = [
  page('Machines', pagePath('/machines')),
  page('Agents', pagePath('/admin/hosts')),
  page('Images', pagePath('/admin/docker/images'))
]
const recent: RecentApp[] = [
  {
    id: 'vm:lab:uuid-1',
    name: 'Build server',
    href: virtualMachineHref('lab', 'uuid-1'),
    openedAt: 2,
    vm: {
      hostId: 'lab',
      uuid: 'uuid-1',
      hostName: 'Lab',
      icon: 'ubuntu',
      state: 'paused',
      stateReason: 'user',
      stale: false,
      canViewScreen: false
    }
  },
  {
    id: 'pixel',
    name: 'Pixel',
    icon: '/api/device-icons/pixel',
    openedAt: 1,
    status: 'running',
    statusKey: 'running',
    statusLabel: 'Running'
  }
]

/** Answers the two reads of the search; a missing answer stays pending. */
const answer = ({
  found,
  recents = recent
}: {
  found?: Partial<WorkspaceSearchResponse> | Promise<WorkspaceSearchResponse> | Error
  recents?: RecentApp[] | Error
}) =>
  vi.mocked(getBff).mockImplementation(url => {
    const result = url === '/api/bff/devices/recent' ? recents : found
    if (result instanceof Error) return Promise.reject(result)
    if (result instanceof Promise) return result
    if (!result) return new Promise(() => undefined)
    return Promise.resolve(Array.isArray(result) ? result : { items: [], partial: false, ...result })
  })
const requests = () => vi.mocked(getBff).mock.calls.map(([url]) => url)

const noList: SearchScope = { label: 'Administration', value: '' }
const content = (props: Partial<ComponentProps<typeof WorkspaceSearchContent>> = {}) => (
  <WorkspaceSearchContent
    scopes={[noList]}
    initialScope={0}
    sections={[]}
    pages={pages}
    pathname='/admin'
    onClose={vi.fn()}
    input={createRef()}
    {...props}
  />
)
const show = (props?: Parameters<typeof content>[0]) => render(content(props), { wrapper: QueryClientWrapper })
const field = () => screen.getByRole('combobox', { name: 'Search workspace' })
const type = (value: string) => fireEvent.change(field(), { target: { value } })

beforeEach(() => {
  answer({ found: {} })
})

describe('ranking', () => {
  it('finds a virtual machine with its state and opens its page', async () => {
    answer({ found: { items: [virtualMachine('Build server', 'uuid-1', 'Running · Operating system · Ubuntu')] } })
    show()
    type('ubuntu')

    expect(await screen.findByRole('option')).toHaveTextContent(
      'Build serverVirtual machines · Running · Operating system · Ubuntu'
    )
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(router.push).toHaveBeenCalledWith('/machines/vm/lab/uuid-1')
  })
})

describe('without matches', () => {
  it('names the page when only the page was searched', () => {
    show({ scopes: [{ ...noList, localByDefault: true, items: () => [] }] })
    type('zebra')

    expect(screen.getByText('No matching items on this page.')).toBeInTheDocument()
    expect(requests()).not.toContain('/api/bff/search?q=zebra&refine=1')
    fireEvent.click(screen.getByRole('button', { name: 'Search workspace too' }))
    expect(requests()).toContain('/api/bff/search?q=zebra&refine=1')
  })
})
