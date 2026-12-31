import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { renamePlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { RenameContainerDialog } from './rename-container-dialog'

vi.mock('@/server/orchestrator/platform/container-actions', () => ({ renamePlatformContainerAction: vi.fn() }))

const onClose = vi.fn()
const onRenamed = vi.fn()

beforeEach(() => vi.clearAllMocks())

const renderDialog = () =>
  render(
    <RenameContainerDialog
      target={{ hostId: 'local', id: 'c1', name: 'web' }}
      onClose={onClose}
      onRenamed={onRenamed}
    />
  )

const submit = () => screen.getByRole('button', { name: 'Rename' })
const type = (value: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value } })

it('offers only a new name that Docker accepts', () => {
  renderDialog()
  expect(submit()).toBeDisabled()
  type('-web')
  expect(submit()).toBeDisabled()
  expect(screen.getByText(/start with a letter or digit/)).toBeInTheDocument()
  type('web-old')
  expect(submit()).toBeEnabled()
})

it('renames the container and closes', async () => {
  renderDialog()
  vi.mocked(renamePlatformContainerAction).mockResolvedValue(actionOk({ id: 'c1', changed: true }))
  type(' web-old ')
  fireEvent.click(submit())
  await waitFor(() => expect(onRenamed).toHaveBeenCalledOnce())
  expect(renamePlatformContainerAction).toHaveBeenCalledWith({ hostId: 'local', id: 'c1', name: 'web-old' })
  expect(onClose).toHaveBeenCalledOnce()
})

it('stays open and explains a refusal', async () => {
  renderDialog()
  vi.mocked(renamePlatformContainerAction).mockResolvedValue(actionError({ message: 'The name is taken.' }))
  type('db')
  fireEvent.click(submit())
  expect(await screen.findByText('Could not rename container')).toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()
})
