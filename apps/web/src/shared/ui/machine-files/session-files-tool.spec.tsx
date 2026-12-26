import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { sessionFilesOf, type SessionFiles } from './session-files'
import { SessionFilesTool } from './session-files-tool'

const mocks = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toast: mocks.toast
}))
vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: () => true }))

const upload = vi.fn<SessionFiles['upload']>()
const list = vi.fn<SessionFiles['list']>()
const files: SessionFiles = { queryKey: ['files'], list, downloadHref: path => `/content?path=${path}`, upload }

const show = (connected = true) =>
  render(
    <TooltipProvider>
      <SessionFilesTool
        files={connected ? files : null}
        connected={connected}
        named
        align='start'
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const choose = (...chosen: File[]) =>
  fireEvent.change(screen.getByLabelText('Upload', { selector: 'input' }), { target: { files: chosen } })

const showPicker = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(HTMLInputElement.prototype, { showPicker })
  list.mockImplementation(async path => ({
    entries: path ? [] : [{ name: 'reports', kind: 'folder', bytes: null, modifiedAt: null }],
    truncated: false
  }))
  upload.mockImplementation(async (_folder, file) => ({ name: file.name }))
})

afterAll(() => {
  Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker')
})

it('sends files to the folder that is open, one after another, and reads it again', async () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Files' }))
  expect(await screen.findByText('Home folder')).toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder reports' }))
  await screen.findByText('This folder is empty.')
  fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
  expect(showPicker).toHaveBeenCalledOnce()

  let finish = (_: { name: string }) => {}
  upload.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve
    })
  )
  const [one, two] = [new File(['1'], 'one.txt'), new File(['2'], 'two.txt')]
  choose(one, two)
  await waitFor(() => expect(upload).toHaveBeenCalledWith('reports', one))
  expect(upload).toHaveBeenCalledTimes(1)
  const before = list.mock.calls.length
  await act(async () => finish({ name: 'one (1).txt' }))
  await waitFor(() => expect(upload).toHaveBeenLastCalledWith('reports', two))
  await waitFor(() =>
    expect(mocks.toast.mock.calls.map(([{ title }]) => title)).toEqual([
      'one (1).txt was uploaded',
      'two.txt was uploaded'
    ])
  )
  await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before))
  expect(list.mock.lastCall?.[0]).toBe('reports')
})

it('goes on after a file that is too large', async () => {
  show()
  const large = new File([], 'disk.img')
  Object.defineProperty(large, 'size', { value: 257 * 1024 ** 2 })
  choose(large, new File(['a'], 'a.txt'))
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledTimes(2))
  expect(mocks.toast.mock.calls[0][0]).toMatchObject({
    title: 'disk.img was not uploaded',
    description: 'The file is larger than 256 MiB.'
  })
  expect(upload).toHaveBeenCalledOnce()
})

it('waits for a session', () => {
  show(false)
  expect(screen.getByRole('button', { name: 'Files' })).toBeDisabled()
})

it('finds the files below the session', () => {
  const { downloadHref } = sessionFilesOf(
    '/api/bff/remote-desktops/office/sessions',
    'wss://rebroid.test/console/remote/sessions/5f2c8d1e'
  )
  expect(downloadHref('q&a/żółć.txt')).toBe(
    '/api/bff/remote-desktops/office/sessions/5f2c8d1e/files/content?path=q%26a%2F%C5%BC%C3%B3%C5%82%C4%87.txt'
  )
})
