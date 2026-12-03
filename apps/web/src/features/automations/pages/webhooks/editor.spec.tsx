import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { renameWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { WebhookEditorPage, WebhookEditorPageSkeleton } from './editor'

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/hooks/use-toast', () => ({ toast }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({ renameWebhookAction: vi.fn() }))

it('renames from the page heading and preserves the draft on failure', async () => {
  const endpoint = {
    id: 'hook',
    name: 'Release',
    enabled: true,
    expiresAt: null,
    allowedMethods: ['POST' as const],
    listeners: []
  }
  const props = {
    endpoint,
    workflows: [],
    targets: [],
    deliveries: [],
    canRun: false,
    canStart: false,
    canSwitchProfile: false
  }
  const { rerender } = render(
    <WebhookEditorPage
      {...props}
      enabled
    />
  )
  const heading = within(screen.getByRole('heading', { level: 1 }))
  const details = screen.getByRole('region', { name: 'Webhook details' })
  expect(screen.getAllByRole('button', { name: 'Copy link' })).toEqual([
    within(details).getByRole('button', { name: 'Copy link' })
  ])
  expect(screen.queryByRole('button', { name: 'Rename webhook' })).toBeNull()
  fireEvent.click(heading.getByRole('button', { name: 'Release' }))
  const input = heading.getByRole('textbox', { name: 'Webhook name' })
  expect(input).toHaveAttribute('maxlength', '100')
  vi.mocked(renameWebhookAction)
    .mockResolvedValueOnce(actionError({ message: 'Name unavailable' }))
    .mockResolvedValueOnce(actionOk({ ...endpoint, name: 'Production' }))
  fireEvent.change(input, { target: { value: ' Production ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Name unavailable' })))
  expect(input).toHaveValue(' Production ')
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(renameWebhookAction).toHaveBeenLastCalledWith('hook', 'Production')
  rerender(
    <WebhookEditorPage
      {...props}
      endpoint={{ ...endpoint, name: 'Production' }}
      enabled={false}
    />
  )
  expect(heading.queryByRole('button')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Production', level: 1 })).toBeVisible()
})

it('keeps listener actions, mappings and multiple delivery outcomes in their owning table rows', () => {
  render(
    <WebhookEditorPage
      endpoint={{
        id: 'endpoint',
        name: 'Release',
        enabled: true,
        expiresAt: null,
        allowedMethods: ['POST'],
        listeners: [
          {
            id: 'listener-a',
            workflowId: 'workflow-a',
            targetDeviceId: 'target-a',
            startPolicy: 'require-running',
            revision: 1,
            mappings: { releaseName: '/release/tag' },
            configuredSecrets: []
          }
        ]
      }}
      workflows={[]}
      targets={[]}
      deliveries={[
        {
          id: 'delivery-a',
          createdAt: '2026-03-19T13:00:00Z',
          outcomes: [
            { listenerId: 'listener-a', workflowId: 'workflow-a', status: 'queued', runId: 'run-a' },
            { listenerId: 'listener-b', workflowId: 'workflow-b', status: 'target_busy' }
          ]
        },
        { id: 'delivery-b', createdAt: '2026-03-19T13:01:00Z', outcomes: [] }
      ]}
      canRun
      canStart={false}
      canSwitchProfile={false}
      enabled
    />
  )
  const listeners = within(screen.getByRole('region', { name: 'Listeners' }))
  expect(listeners.getByRole('columnheader', { name: /Workflow/ })).toBeVisible()
  expect(listeners.getByRole('button', { name: 'Add listener' })).toBeVisible()
  const listener = within(listeners.getByRole('row', { name: /workflow-a/ }))
  expect(listener.getByText('target-a')).toBeVisible()
  expect(listener.getByText('releaseName ← /release/tag')).toBeVisible()
  expect(listener.getByRole('button', { name: 'Edit bindings' })).toBeVisible()
  expect(listener.getByRole('button', { name: 'Remove listener' })).toBeVisible()
  const deliveries = within(screen.getByRole('region', { name: 'Recent deliveries' }))
  expect(deliveries.getByRole('columnheader', { name: /Listener outcomes/ })).toBeVisible()
  expect(deliveries.getAllByRole('row')).toHaveLength(3)
  const first = within(deliveries.getByRole('row', { name: /delivery-a/ }))
  expect(first.getByText('Target busy')).toBeVisible()
  expect(first.getByText('Run queued')).toBeVisible()
  expect(first.getByRole('link', { name: 'Open run' })).toHaveAttribute(
    'href',
    '/automations/workflow-a/traces?run=run-a'
  )
  expect(deliveries.getByRole('row', { name: /delivery-b/ })).toHaveTextContent('No active listeners')
})

it('uses the same two table headers during loading and renders compact empty states when ready', () => {
  const { rerender } = render(<WebhookEditorPageSkeleton />)
  const listeners = screen.getByRole('region', { name: 'Listeners' })
  const deliveries = screen.getByRole('region', { name: 'Recent deliveries' })
  expect(listeners).toHaveAttribute('data-surface', 'plain')
  expect(deliveries).toHaveAttribute('data-surface', 'plain')
  expect(within(listeners).getByRole('columnheader', { name: /Input mappings/ })).toBeVisible()
  expect(within(deliveries).getByRole('columnheader', { name: /Delivery ID/ })).toBeVisible()
  expect(screen.queryByText('No deliveries yet')).toBeNull()
  expect(screen.getByRole('button', { name: 'Refresh deliveries' })).toBeDisabled()
  rerender(
    <WebhookEditorPage
      endpoint={{
        id: 'hook',
        name: 'Release',
        enabled: true,
        allowedMethods: ['POST'],
        expiresAt: null,
        listeners: []
      }}
      deliveries={[]}
      workflows={[]}
      targets={[]}
      enabled
      canRun={false}
      canStart={false}
      canSwitchProfile={false}
    />
  )
  expect(screen.getByRole('heading', { name: 'No listeners yet' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'No deliveries yet' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Refresh deliveries' })).toBeEnabled()
})
