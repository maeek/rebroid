import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSheetProvider,
  ContextMenuTrigger
} from './context-menu'

const reason = 'A device uses this file.'
const items = (onDelete: () => void, disabledReason: string | null) => (
  <>
    <ContextMenuItem>Open</ContextMenuItem>
    <ContextMenuSeparator />
    <ContextMenuItem
      variant='danger'
      disabledReason={disabledReason}
      onSelect={onDelete}
    >
      Delete
    </ContextMenuItem>
  </>
)
const openMenu = async (onDelete: () => void, disabledReason: string | null) => {
  render(
    <ContextMenu>
      <ContextMenuTrigger>Row</ContextMenuTrigger>
      <ContextMenuContent>{items(onDelete, disabledReason)}</ContextMenuContent>
    </ContextMenu>
  )
  fireEvent.contextMenu(screen.getByText('Row'))
  return screen.findByRole('menuitem', { name: 'Delete' })
}
const openSheet = (onDelete: () => void, disabledReason: string | null, close = vi.fn()) => {
  render(<ContextMenuSheetProvider value={{ close }}>{items(onDelete, disabledReason)}</ContextMenuSheetProvider>)
  return screen.getByRole('button', { name: 'Delete' })
}

describe('an action that cannot run now', () => {
  it('keeps its name in a menu, and says why as its description', async () => {
    const onDelete = vi.fn()
    const item = await openMenu(onDelete, reason)
    expect(item).toHaveAttribute('data-disabled')
    expect(item).toHaveAccessibleDescription(reason)
    fireEvent.click(item)
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('does the same in a bottom sheet', () => {
    const onDelete = vi.fn()
    const item = openSheet(onDelete, reason)
    expect(item).toBeDisabled()
    expect(item).toHaveAccessibleDescription(reason)
    fireEvent.click(item)
    expect(onDelete).not.toHaveBeenCalled()
  })
})

describe('an action that can run', () => {
  it('runs from a menu, where a separator stands before it', async () => {
    const onDelete = vi.fn()
    const item = await openMenu(onDelete, null)
    expect(item).toHaveAttribute('data-variant', 'danger')
    expect(screen.getByRole('separator')).toBeInTheDocument()
    fireEvent.click(item)
    expect(onDelete).toHaveBeenCalledOnce()
  })

  it('runs from a bottom sheet and closes it', () => {
    const onDelete = vi.fn()
    const close = vi.fn()
    const item = openSheet(onDelete, null, close)
    expect(screen.getByRole('separator')).toBeInTheDocument()
    fireEvent.click(item)
    expect(onDelete).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })
})
