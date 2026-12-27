import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBlob } from '@/lib/save-url'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { sharedFolderOf } from './shared-folder'
import { SharedFolderSection } from './shared-folder-section'

vi.mock('@/lib/save-url', () => ({ saveBlob: vi.fn(), saveUrl: vi.fn() }))

let computers = 0
/** The folders stay for as long as the page, so every test has a computer of its own. */
const setUp = (onConnect?: () => void) => {
  computers += 1
  const computer = `test-${computers}`
  const folder = sharedFolderOf(computer)
  render(
    <SharedFolderSection
      computer={computer}
      onConnect={onConnect}
    />,
    { wrapper: QueryClientWrapper }
  )
  return folder
}
const announce = (folder: ReturnType<typeof sharedFolderOf>, accepted: boolean) =>
  act(async () => void (await folder.answer({ id: 0, fileId: 0, op: 'announced', accepted })))

beforeEach(() => vi.clearAllMocks())

describe('SharedFolderSection', () => {
  it('says that nothing is connected, and connects', async () => {
    const onConnect = vi.fn()
    const folder = setUp(onConnect)
    expect(screen.getByText('Remote Desktop is not connected')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(onConnect).toHaveBeenCalledOnce()

    act(folder.connected)
    await announce(folder, true)
    expect(screen.queryByText('Remote Desktop is not connected')).toBeNull()
    expect(screen.getByText(/the drive named Rebroid/)).toBeInTheDocument()
  })

  it('offers no connection where none can open', () => {
    setUp()
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
  })

  it('names another way when the computer does not take the folder', async () => {
    const folder = setUp()
    act(folder.connected)
    await announce(folder, false)
    expect(screen.getByText('The computer did not open this folder')).toBeInTheDocument()
    expect(screen.getByText(/use an SSH connection there/)).toBeInTheDocument()
  })

  it('shows what the computer puts there, and saves it', async () => {
    const folder = setUp()
    act(folder.connected)
    await act(async () => {
      const created = await folder.answer({
        id: 1,
        fileId: 0,
        op: 'create',
        path: '\\report.txt',
        disposition: 2,
        options: 0
      })
      const fileId = created?.fileId ?? 0
      await folder.answer({ id: 2, fileId, op: 'write', offset: 0, data: new TextEncoder().encode('done') })
      await folder.answer({ id: 0, fileId, op: 'close' })
    })

    fireEvent.click((await screen.findAllByRole('button', { name: /Download report\.txt/ }))[0])
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'report.txt'))
    expect(await vi.mocked(saveBlob).mock.calls[0][0].text()).toBe('done')
  })

  it('creates a folder for the computer', async () => {
    const folder = setUp()
    fireEvent.click((await screen.findAllByRole('button', { name: 'New folder' }))[0])
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'work' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /Create/ }))
    await waitFor(() => expect(folder.list('').map(entry => entry.name)).toEqual(['work']))
  })
})
