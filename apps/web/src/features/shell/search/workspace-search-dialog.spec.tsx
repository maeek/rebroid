import { createRef, type ComponentProps } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { pagePath } from '@/shared/navigation/path'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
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
  page('Hosts', pagePath('/admin/virtual-machines/hosts')),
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
const groupNames = () => screen.getAllByRole('group').map(group => group.getAttribute('aria-label'))
const optionsOf = (group: string) =>
  within(screen.getByRole('group', { name: group }))
    .getAllByRole('option')
    .map(option => option.textContent)
const selected = () => screen.getByRole('option', { selected: true })

beforeEach(() => {
  answer({ found: {} })
})

describe('an empty search', () => {
  it('shows the recent machines, then every page, from one read', async () => {
    show()

    expect(await screen.findByRole('group', { name: 'Recent machines' })).toBeInTheDocument()
    expect(groupNames()).toEqual(['Recent machines', 'Pages'])
    expect(optionsOf('Recent machines')).toEqual([
      'Build serverVirtual machines · Paused (By user) · Lab',
      'PixelDevices · Running'
    ])
    expect(optionsOf('Pages')).toEqual(['Machines', 'Hosts', 'Images'])
    expect(selected()).toHaveTextContent('Build server')
    expect(requests()).toEqual(['/api/bff/devices/recent'])
  })

  it('leaves out the rows and sections of the page', async () => {
    show({
      scopes: [{ ...noList, items: () => [{ key: 'row', title: 'A row', detail: '' }] }],
      sections: [{ key: 'section', title: 'Time zone', detail: '', navigation: 'section' }]
    })

    await screen.findByRole('group', { name: 'Recent machines' })
    expect(screen.queryByRole('option', { name: /A row|Time zone/ })).toBeNull()
  })

  it('still shows the pages when the recent machines cannot be read, and reads them again on request', async () => {
    answer({ recents: new Error('Unavailable.') })
    show()

    expect(await screen.findByText('Some results could not be loaded.')).toBeInTheDocument()
    expect(groupNames()).toEqual(['Pages'])
    answer({})
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('group', { name: 'Recent machines' })).toBeInTheDocument()
    expect(screen.queryByText('Some results could not be loaded.')).toBeNull()
  })

  it('shows the shortcuts in the phone drawer and reads nothing', () => {
    show({ shortcuts: <p>Saved devices</p> })

    expect(screen.getByText('Saved devices')).toBeVisible()
    expect(screen.queryByRole('option')).toBeNull()
    expect(getBff).not.toHaveBeenCalled()
  })

  it('names its groups in Polish', async () => {
    renderWithLocale(content(), 'pl', { wrapper: QueryClientWrapper })

    expect(await screen.findByRole('group', { name: 'Ostatnie maszyny' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Strony' })).toBeInTheDocument()
  })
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

  const rows = (...titles: string[]): SearchScope => ({
    label: 'Groups',
    category: 'groups',
    value: '',
    items: () => titles.map(title => ({ key: title, title, detail: '' }))
  })

  it('puts an exact name from elsewhere before a weaker match on the page and selects it', async () => {
    answer({ found: { items: [virtualMachine('build', 'uuid-1')] } })
    show({ scopes: [rows('Nightly builders')] })
    type('build')

    await screen.findByRole('group', { name: 'Elsewhere in Rebroid' })
    expect(groupNames()).toEqual(['Elsewhere in Rebroid', 'In Groups'])
    expect(selected()).toHaveTextContent('build')
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(selected()).toHaveTextContent('Nightly builders')
  })

  it('keeps the page first when it matches as well', async () => {
    answer({ found: { items: [virtualMachine('Build server', 'uuid-1')] } })
    show({ scopes: [rows('Builders')] })
    type('build')

    await screen.findByRole('group', { name: 'Elsewhere in Rebroid' })
    expect(groupNames()).toEqual(['In Groups', 'Elsewhere in Rebroid'])
    expect(selected()).toHaveTextContent('Builders')
  })

  it('gives machines and pages places of their own', async () => {
    const manyPages = Array.from({ length: 7 }, (_, index) =>
      page(`Host page ${index}`, pagePath('/admin/docker/images/[hostId]/[id]', { hostId: 'local', id: String(index) }))
    )
    answer({ found: { items: [virtualMachine('My host', 'uuid-1')] } })
    show({ pages: manyPages })
    type('host')

    await screen.findByRole('option', { name: /My host/ })
    expect(optionsOf('Elsewhere in Rebroid')).toEqual([
      'Host page 0',
      'Host page 1',
      'Host page 2',
      'Host page 3',
      'Host page 4',
      'My hostVirtual machines · Running · Lab'
    ])
  })

  it('offers sections last, once the search has answered', async () => {
    const response = Promise.withResolvers<WorkspaceSearchResponse>()
    answer({ found: response.promise })
    show({ sections: [{ key: 'section', title: 'Host', detail: '', navigation: 'section' }] })
    type('host')

    expect(groupNames()).toEqual(['Elsewhere in Rebroid'])
    response.resolve({ items: [virtualMachine('My host', 'uuid-1')], partial: false })
    await screen.findByRole('group', { name: 'On this page' })
    expect(groupNames()).toEqual(['Elsewhere in Rebroid', 'On this page'])
    expect(selected()).toHaveTextContent('Hosts')
  })
})

describe('the list of the page', () => {
  const machines: SearchScope = {
    label: 'Machines',
    category: 'devices',
    value: '',
    items: () => [
      {
        key: virtualMachineHref('lab', 'uuid-1'),
        href: virtualMachineHref('lab', 'uuid-1'),
        title: 'Scanner',
        detail: 'Running'
      }
    ]
  }

  it('is not repeated elsewhere, where a machine that its filters hide still shows', async () => {
    answer({ found: { items: [virtualMachine('Scanner', 'uuid-1'), virtualMachine('Scanner two', 'uuid-2')] } })
    show({ scopes: [machines], pathname: '/machines' })
    type('scanner')

    await screen.findByRole('group', { name: 'Elsewhere in Rebroid' })
    expect(optionsOf('In Machines')).toEqual(['ScannerRunning'])
    expect(optionsOf('Elsewhere in Rebroid')).toEqual(['Scanner twoVirtual machines · Running · Lab'])
    expect(requests()).toContain('/api/bff/search?q=scanner&refine=1')
  })

  it('covers its own area when its rows are not links', async () => {
    show({ scopes: [{ label: 'APK library', category: 'apkLibrary', value: '', items: () => [] }] })
    type('maps')

    await waitFor(() => expect(requests()).toContain('/api/bff/search?q=maps&refine=1&exclude=APK+library'))
  })
})

describe('without matches', () => {
  const noPages = { pages: [] }

  it('says so only once the search has answered', async () => {
    const response = Promise.withResolvers<WorkspaceSearchResponse>()
    answer({ found: response.promise })
    show(noPages)
    type('zebra')

    expect(screen.getByText('Searching…')).toBeInTheDocument()
    expect(screen.queryByText('No results.')).toBeNull()
    response.resolve({ items: [], partial: false })
    expect(await screen.findByText('No results.')).toBeInTheDocument()
  })

  it('says nothing about the page when something matched elsewhere', async () => {
    answer({ found: { items: [virtualMachine('Zebra', 'uuid-1')] } })
    show(noPages)
    type('zebra')

    await screen.findByRole('option', { name: /Zebra/ })
    expect(screen.queryByText(/No results|No matching items/)).toBeNull()
  })

  it('only warns when part of the search failed', async () => {
    answer({ found: { partial: true } })
    show(noPages)
    type('zebra')

    expect(await screen.findByText('Some results could not be loaded.')).toBeInTheDocument()
    expect(screen.queryByText('No results.')).toBeNull()
  })

  it('names the page when only the page was searched', () => {
    show({ scopes: [{ ...noList, localByDefault: true, items: () => [] }] })
    type('zebra')

    expect(screen.getByText('No matching items on this page.')).toBeInTheDocument()
    expect(requests()).not.toContain('/api/bff/search?q=zebra&refine=1')
    fireEvent.click(screen.getByRole('button', { name: 'Search workspace too' }))
    expect(requests()).toContain('/api/bff/search?q=zebra&refine=1')
  })
})
