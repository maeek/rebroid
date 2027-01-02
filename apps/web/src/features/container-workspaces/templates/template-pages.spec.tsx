import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { saveWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { managedTemplate, previewOptionReads } from './preview-data'
import { NewTemplateLoading, NewTemplatePage } from './template-pages'

const navigation = vi.hoisted(() => ({ query: '', push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/workspaces/templates/new',
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(navigation.query)
}))
vi.mock('@/shared/ui/zones/use-zone-directory', () => ({ useZoneDirectory: () => undefined }))
vi.mock('@/server/orchestrator/container-workspaces/template-actions', () => ({
  saveWorkspaceTemplateAction: vi.fn()
}))

const showNew = (query: string) => {
  navigation.query = query
  return render(
    <TooltipProvider>
      <NewTemplatePage {...previewOptionReads} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(actionOk(managedTemplate))
})

describe('a new workspace', () => {
  it('loads as the step that the address names', () => {
    navigation.query = 'image=browser'
    render(<NewTemplateLoading />, { wrapper: QueryClientWrapper })
    expect(screen.getByText(/^Everyone who starts this workspace gets a container/)).toBeInTheDocument()
  })

  it('offers app arguments only where the app takes them', () => {
    showNew('image=desktop')
    expect(screen.queryByText('App arguments')).toBeNull()
  })
})
