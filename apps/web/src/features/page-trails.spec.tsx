import type { ReactElement } from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RuntimeContainerDetailPageLoading } from '@/features/platform/components/platform-page-skeletons/platform-container-detail-page-skeleton'
import { ImageBuilderLayout } from '@/features/platform/pages/runtime-image-builder/ui/image-builder-layout'
import { SecurityAuditPageClient } from '@/features/platform/pages/security-audit/page-client'
import { VolumesPageClient } from '@/features/virtual-machines/admin/volumes-page-client'
import {
  NewMachineLoading,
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
  saveVirtualMachineTemplateAction: vi.fn()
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
    ).toEqual(['Administration', 'Storage pools', 'pool-1', 'Volumes'])
  })

  it('ends at the pool on its overview', () => {
    expect(trailOf(<VolumesPageClient poolUuid='pool-1' />).text).toEqual(['Administration', 'Storage pools', 'pool-1'])
  })

  it('keeps new templates under Templates', () => {
    const editor = trailOf(
      <TemplateEditorPage
        template={null}
        hosts={[]}
      />
    )
    expect(editor.text).toEqual(['Administration', 'Templates', 'New template'])
    expect(editor.links).toMatchObject({ Templates: '/admin/virtual-machines/templates' })
  })

  it('shows the same trail while a new template loads', () => {
    expect(trailOf(<NewTemplateLoading />).text).toEqual(['Administration', 'Templates', 'New template'])
  })

  it('does not call an existing template new while it loads', () => {
    expect(trailOf(<TemplateEditorLoading />).text).toEqual(['Administration', 'Templates'])
  })

  it('shows the whole trail while the new machine page loads', () => {
    const { text, links } = trailOf(<NewMachineLoading />)
    expect(text).toEqual(['Machines', 'New machine', 'Virtual machine', 'Custom virtual machine'])
    expect(links).toMatchObject({ 'New machine': '/machines/new', 'Virtual machine': '/machines/new/vm' })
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

  it('puts the security audit under Administration', () => {
    expect(trailOf(<SecurityAuditPageClient audit={null} />).text).toEqual(['Administration', 'Security audit'])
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
