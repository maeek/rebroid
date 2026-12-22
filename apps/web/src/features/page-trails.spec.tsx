import type { ReactElement } from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AllRunsUnavailable } from '@/features/automations/pages/active-workflow-runs/all-runs-content'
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
    ).toEqual(['Virtual machines', 'Storage pools', 'pool-1', 'Volumes'])
  })

  it('ends at the pool on its overview', () => {
    expect(trailOf(<VolumesPageClient poolUuid='pool-1' />).text).toEqual([
      'Virtual machines',
      'Storage pools',
      'pool-1'
    ])
  })

  it('keeps templates under Virtual machines, before and after loading', () => {
    const editor = trailOf(
      <TemplateEditorPage
        template={null}
        hosts={[]}
      />
    )
    expect(editor.text).toEqual(['Virtual machines', 'Templates', 'New template'])
    expect(editor.links).toMatchObject({ Templates: '/virtual-machines/templates' })
  })

  it('shows the same trail while a new template loads', () => {
    expect(trailOf(<NewTemplateLoading />).text).toEqual(['Virtual machines', 'Templates', 'New template'])
  })

  it('does not call an existing template new while it loads', () => {
    expect(trailOf(<TemplateEditorLoading />).text).toEqual(['Virtual machines', 'Templates'])
  })

  it('shows the whole trail while the new machine page loads', () => {
    const { text, links } = trailOf(<NewMachineLoading />)
    expect(text).toHaveLength(3)
    expect(text.slice(0, 2)).toEqual(['Machines', 'New virtual machine'])
    expect(links).toMatchObject({ Machines: '/machines', 'New virtual machine': '/machines/new/vm' })
  })

  it('puts the run pages under Automations', () => {
    expect(trailOf(<AllRunsUnavailable />).text[0]).toBe('Automations')
  })

  it('puts the security audit under Security', () => {
    expect(trailOf(<SecurityAuditPageClient audit={null} />).text).toEqual(['Security', 'Security audit'])
  })

  it.each([
    ['gapps', ['Docker', 'Images', 'Image builder']],
    ['custom', ['Docker', 'Images', 'Image builder', 'Custom builder']]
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
