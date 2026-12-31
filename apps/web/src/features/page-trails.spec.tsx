import type { ReactElement } from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RuntimeContainerDetailPageLoading } from '@/features/platform/components/platform-page-skeletons/platform-container-detail-page-skeleton'
import { ImportMachineLoading } from '@/features/virtual-machines/import/import-machine-page'
import { TemplateEditorLoading } from '@/features/virtual-machines/provisioning/template-editor-page'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'

vi.mock('next/navigation', () => ({
  useParams: () => ({}),
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/provisioning-actions', () => ({
  createVirtualMachineAction: vi.fn(),
  importVirtualMachineAction: vi.fn(),
  saveVirtualMachineTemplateAction: vi.fn()
}))

vi.mock('@/server/orchestrator/container-workspaces/template-actions', () => ({
  saveWorkspaceTemplateAction: vi.fn(),
  deleteWorkspaceTemplateAction: vi.fn()
}))

/** The crumbs of a page as text, and where the linked ones lead. */
const trailOf = (page: ReactElement) => {
  render(page, { wrapper: QueryClientWrapper })
  const trail = screen.getByRole('navigation', { name: 'breadcrumb' })
  return {
    text: within(trail)
      .getAllByRole('listitem')
      .map(item => item.textContent)
      .filter(Boolean),
    links: Object.fromEntries(
      within(trail)
        .queryAllByRole('link')
        .map(link => [link.textContent, link.getAttribute('href')])
    )
  }
}

describe('page trails', () => {
  it('does not call an existing template new while it loads', () => {
    expect(trailOf(<TemplateEditorLoading />).text).toEqual(['Administration', 'Virtual machines', 'Templates'])
  })

  it('shows the whole trail while the import page loads', () => {
    const { text } = trailOf(<ImportMachineLoading />)
    expect(text).toEqual(['Machines', 'New machine', 'Virtual machine', 'Import virtual machine'])
  })

  it('gives each section of a container its own crumb', () => {
    expect(trailOf(<RuntimeContainerDetailPageLoading view='logs' />).text).toEqual([
      'Administration',
      'Docker',
      'Containers',
      'Container',
      'Logs'
    ])
  })
})
