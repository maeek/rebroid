import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { renameWebhookAction, updateWebhookListenerAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { WebhookEditorPage, WebhookEditorPageSkeleton } from './editor'

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh }) }))
vi.mock('@/hooks/use-toast', () => ({ toast }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  renameWebhookAction: vi.fn(),
  updateWebhookListenerAction: vi.fn()
}))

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
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Something went wrong.', detail: 'Name unavailable' })
    )
  )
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
            target: { kind: 'device', id: 'target-a' },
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
    '/automations/workflows/workflow-a/runs/run-a'
  )
  expect(deliveries.getByRole('row', { name: /delivery-b/ })).toHaveTextContent('No active listeners')
})

it('uses the same two table headers during loading and renders compact empty states when ready', () => {
  const { rerender } = render(<WebhookEditorPageSkeleton />)
  const listeners = screen.getByRole('region', { name: 'Listeners' })
  const deliveries = screen.getByRole('region', { name: 'Recent deliveries' })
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

it('reviews the exact skipped listener and requires access to the workflow and target', async () => {
  const listener = (id: string, device: string) => ({
    id,
    workflowId: 'workflow',
    targetDeviceId: device,
    target: { kind: 'device' as const, id: device },
    startPolicy: 'require-running' as const,
    revision: 1,
    mappings: { tag: '/' + id },
    configuredSecrets: []
  })
  const endpoint = {
    id: 'hook',
    name: 'Release',
    enabled: true,
    expiresAt: null,
    allowedMethods: ['POST' as const],
    listeners: [listener('first', 'phone'), listener('second', 'tablet')]
  }
  const props = {
    endpoint,
    workflows: [
      {
        id: 'workflow',
        name: 'Deploy',
        machineInputs: [{ key: 'machine', type: 'android' as const }],
        tags: [],
        description: null,
        topLevelStepCount: 1,
        inputRevision: 7,
        inputs: [{ key: 'tag', type: 'text' as const }]
      }
    ],
    targets: [{ id: 'tablet', name: 'Tablet', verified: true, transport: 'usb' as const }],
    deliveries: [
      {
        id: 'delivery',
        createdAt: '2026-03-19T13:00:00Z',
        outcomes: [
          { listenerId: 'second', workflowId: 'workflow', status: 'workflow_changed' as const },
          { listenerId: 'removed', workflowId: 'workflow', status: 'workflow_changed' as const }
        ]
      }
    ],
    canRun: true,
    canStart: false,
    canSwitchProfile: false,
    enabled: true
  }
  vi.mocked(updateWebhookListenerAction).mockResolvedValue(actionOk(endpoint))
  const { rerender } = render(<WebhookEditorPage {...props} />)
  fireEvent.click(screen.getByRole('button', { name: 'Review bindings' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Edit listener bindings' }))
  expect(dialog.getByText(/Deploy on Tablet/)).toBeVisible()
  expect(dialog.getByLabelText('tag JSON Pointer')).toHaveValue('/second')
  fireEvent.click(dialog.getByRole('button', { name: 'Save bindings' }))
  await waitFor(() =>
    expect(updateWebhookListenerAction).toHaveBeenCalledWith(
      'hook',
      'second',
      expect.objectContaining({ workflowRevision: 7 })
    )
  )
  expect(screen.getByText('Listener removed')).toBeVisible()
  rerender(
    <WebhookEditorPage
      {...props}
      canRun={false}
    />
  )
  expect(screen.queryByRole('button', { name: 'Review bindings' })).toBeNull()
  rerender(
    <WebhookEditorPage
      {...props}
      targets={[]}
    />
  )
  expect(screen.queryByRole('button', { name: 'Review bindings' })).toBeNull()
})
