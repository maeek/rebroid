import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewTemplate, previewWorkspace } from '../preview-data'
import { WorkspaceChoices } from './workspace-choices'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'
import type { PageRead } from '@/shared/model/streamed'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({ createContainerWorkspaceAction: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

it('starts an app with one click, and only once the containers of the account are known', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  const own = Promise.withResolvers<PageRead<ContainerWorkspaces>>()
  render(
    <WorkspaceChoices
      templates={{ value: { ok: true, data: { templates: [previewTemplate] } } }}
      workspaces={{ pending: own.promise }}
      userId='someone-else'
    />,
    { wrapper: QueryClientWrapper }
  )
  const row = screen.getByRole('button', { name: previewTemplate.name })
  expect(row).toBeDisabled()
  await act(async () => own.resolve({ ok: true, data: { workspaces: [previewWorkspace] } }))
  fireEvent.click(row)
  await waitFor(() => expect(push).toHaveBeenCalledWith(`/machines/containers/${previewWorkspace.id}`))
  expect(createContainerWorkspaceAction).toHaveBeenCalledExactlyOnceWith({ templateId: previewTemplate.id })
})
