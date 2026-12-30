import type { ReactElement } from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { managedTemplate, previewOptionReads } from '@/features/container-workspaces/templates/preview-data'
import {
  NewTemplateLoading as NewWorkspaceTemplateLoading,
  NewTemplatePage as NewWorkspaceTemplatePage,
  TemplateLoading as WorkspaceTemplateLoading,
  TemplatePage as WorkspaceTemplatePage
} from '@/features/container-workspaces/templates/template-pages'
import { RuntimeContainerDetailPageLoading } from '@/features/platform/components/platform-page-skeletons/platform-container-detail-page-skeleton'
import { ImageBuilderLayout } from '@/features/platform/pages/runtime-image-builder/ui/image-builder-layout'
import { SecurityAuditPageClient } from '@/features/platform/pages/security-audit/page-client'
import { VolumesPageClient } from '@/features/virtual-machines/admin/volumes-page-client'
import { ImportMachineLoading } from '@/features/virtual-machines/import/import-machine-page'
import { NewMachineLoading } from '@/features/virtual-machines/provisioning/new-machine-page'
import {
  NewTemplateLoading,
  TemplateEditorLoading,
  TemplateEditorPage
} from '@/features/virtual-machines/provisioning/template-editor-page'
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
  it('names the pool before its tab', () => {
    expect(
      trailOf(
        <VolumesPageClient
          poolUuid='pool-1'
          view='volumes'
        />
      ).text
    ).toEqual(['Administration', 'Virtual machines', 'Storage', 'pool-1', 'Volumes'])
  })

  it('ends at the pool on its overview', () => {
    expect(trailOf(<VolumesPageClient poolUuid='pool-1' />).text).toEqual([
      'Administration',
      'Virtual machines',
      'Storage',
      'pool-1'
    ])
  })

  it('keeps new templates under Templates', () => {
    const editor = trailOf(
      <TemplateEditorPage
        template={null}
        hosts={{ value: { ok: true, data: [] } }}
      />
    )
    expect(editor.text).toEqual(['Administration', 'Virtual machines', 'Templates', 'New template'])
    expect(editor.links).toMatchObject({ Templates: '/admin/virtual-machines/templates' })
  })

  it('shows the same trail while a new template loads', () => {
    expect(trailOf(<NewTemplateLoading />).text).toEqual([
      'Administration',
      'Virtual machines',
      'Templates',
      'New template'
    ])
  })

  it('does not call an existing template new while it loads', () => {
    expect(trailOf(<TemplateEditorLoading />).text).toEqual(['Administration', 'Virtual machines', 'Templates'])
  })

  it('shows the whole trail while the new machine page loads', () => {
    const { text, links } = trailOf(<NewMachineLoading />)
    expect(text).toEqual(['Machines', 'New machine', 'Virtual machine', 'Custom virtual machine'])
    expect(links).toMatchObject({ 'New machine': '/machines/new', 'Virtual machine': '/machines/new/vm' })
  })

  it('shows the whole trail while the import page loads', () => {
    const { text } = trailOf(<ImportMachineLoading />)
    expect(text).toEqual(['Machines', 'New machine', 'Virtual machine', 'Import virtual machine'])
  })

  it.each([
    ['ready', () => <NewWorkspaceTemplatePage {...previewOptionReads} />],
    ['loading', () => <NewWorkspaceTemplateLoading />]
  ])('keeps a new workspace under Workspaces while it is %s', (_state, page) => {
    const { text, links } = trailOf(page())
    expect(text).toEqual(['Administration', 'Apps and desktops', 'Workspaces', 'New workspace'])
    expect(links).toMatchObject({ Workspaces: '/admin/workspaces/templates' })
  })

  it('names the workspace that is edited', () => {
    expect(
      trailOf(
        <WorkspaceTemplatePage
          {...previewOptionReads}
          template={managedTemplate}
        />
      ).text
    ).toEqual(['Administration', 'Apps and desktops', 'Workspaces', 'Chromium'])
  })

  it('does not call an existing workspace new while it loads', () => {
    expect(trailOf(<WorkspaceTemplateLoading />).text).toEqual(['Administration', 'Apps and desktops', 'Workspaces'])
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

  it('puts the security audit under Security', () => {
    expect(trailOf(<SecurityAuditPageClient />).text).toEqual(['Administration', 'Security', 'Security audit'])
  })

  it.each([
    ['gapps', ['Administration', 'Docker', 'Images', 'Image builder']],
    ['custom', ['Administration', 'Docker', 'Images', 'Image builder', 'Custom image']]
  ] as const)('gives the %s image builder its own crumb', (mode, crumbs) => {
    const { text } = trailOf(
      <ImageBuilderLayout
        mode={mode}
        actions={null}
      >
        content
      </ImageBuilderLayout>
    )
    expect(text).toEqual(crumbs)
  })
})
