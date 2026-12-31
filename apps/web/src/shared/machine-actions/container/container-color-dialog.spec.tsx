// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { setContainerWorkspaceColorAction } from '@/server/orchestrator/container-workspaces/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { ContainerColorDialog } from './container-color-dialog'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({ setContainerWorkspaceColorAction: vi.fn() }))

const save = vi.mocked(setContainerWorkspaceColorAction)
const workspace = { id: 'workspace-1', name: 'Research browser', image: { id: 'chromium' } } as ContainerWorkspace
const show = () => {
  const onSaved = vi.fn()
  const onOpenChange = vi.fn()
  render(
    <ContainerColorDialog
      workspace={{ ...workspace, color: 'blue' }}
      open
      onOpenChange={onOpenChange}
      onSaved={onSaved}
    />
  )
  return { onSaved, onOpenChange }
}

beforeEach(() => save.mockReset())

it('starts from the saved color, saves the chosen one and closes', async () => {
  const saved = { ...workspace, color: 'teal' as const }
  save.mockResolvedValue(actionOk(saved, 'saved'))
  const { onSaved, onOpenChange } = show()
  expect(screen.getByRole('radio', { name: 'Blue' })).toBeChecked()

  fireEvent.click(screen.getByRole('radio', { name: 'Teal' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: workspace.id, change: { color: 'teal' } })
  expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved)
})

it('stays open and says why a color was not saved', async () => {
  save.mockResolvedValue(actionError({ code: 'conflict', message: 'Could not save the color.', status: 409 }))
  const { onOpenChange } = show()
  fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('alert')).toBeVisible()
  expect(save).toHaveBeenCalledWith({ id: workspace.id, change: { color: null } })
  expect(onOpenChange).not.toHaveBeenCalled()
})
