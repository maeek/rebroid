import { type ReactElement } from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WorkspaceSearchContext, type RegisteredScope } from '@/shared/ui/workspace-search/search-context'
import { DataGridWorkspace } from './data-grid-workspace'

const registeredScope = (
  renderer: (ui: ReactElement) => unknown,
  search: Parameters<typeof DataGridWorkspace>[0]['search']
) => {
  let scope: RegisteredScope | undefined
  renderer(
    <WorkspaceSearchContext.Provider
      value={{
        register: entry => {
          scope = entry
          return () => undefined
        },
        open: vi.fn(),
        gridReaders: new Map()
      }}
    >
      <DataGridWorkspace search={search}>
        <div>Grid content</div>
      </DataGridWorkspace>
    </WorkspaceSearchContext.Provider>
  )
  return scope!.read()
}

describe('DataGridWorkspace', () => {
  it('names its workspace search scope from the declared scope, not the placeholder', () => {
    const search = {
      value: '',
      placeholder: 'Find a phone',
      scope: 'machines',
      onChange: () => undefined,
      onSubmit: () => undefined
    } as const
    expect(registeredScope(render, search)).toMatchObject({ label: 'Machines', category: 'devices' })
  })
})
