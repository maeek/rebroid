import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RuntimeFileList } from './runtime-file-list'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'

it('moves focus through the full folder without opening a file', () => {
  const files = Array.from({ length: 21 }, (_, index): ApplicationRuntimeFile => ({
    name: `File ${index + 1}`,
    path: `/data/file-${index + 1}`,
    type: 'file',
    sizeBytes: 1024,
    modifiedAt: null,
    itemCount: null
  }))
  const onOpen = vi.fn()
  render(
    <RuntimeFileList
      canManageFiles
      listing={{ files, loading: false, error: null, onRefresh: vi.fn() }}
      view={{ searchQuery: '', sort: 'name', sortDirection: 'asc', onSearchChange: vi.fn(), onSort: vi.fn() }}
      actions={{
        onOpen,
        onPrefetch: vi.fn(),
        onDownload: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn()
      }}
    />
  )

  const first = screen.getByRole('button', { name: 'File 1' })
  const second = screen.getByRole('button', { name: 'File 2' })
  const last = screen.getByRole('button', { name: 'File 21' })
  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowDown' })
  expect(second).toHaveFocus()
  fireEvent.keyDown(second, { key: 'ArrowUp' })
  expect(first).toHaveFocus()
  fireEvent.keyDown(first, { key: 'End' })
  expect(last).toHaveFocus()
  fireEvent.keyDown(last, { key: 'ArrowDown' })
  expect(last).toHaveFocus()
  fireEvent.keyDown(last, { key: 'Home' })
  expect(first).toHaveFocus()
  expect(onOpen).not.toHaveBeenCalled()
})
