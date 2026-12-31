import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import {
  copyWebhookLinkAction,
  createWebhookAction,
  rotateWebhookAction
} from '@/server/orchestrator/automations/webhook-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { CreateWebhookDialog, EndpointActions, RemoveListener } from './endpoint-actions'

const endpoint = {
  id: 'public-id',
  name: 'Release',
  enabled: true,
  allowedMethods: ['POST' as const],
  expiresAt: null,
  listeners: []
}
const { push, toast } = vi.hoisted(() => ({ push: vi.fn(), toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  createWebhookAction: vi.fn(),
  copyWebhookLinkAction: vi.fn(),
  rotateWebhookAction: vi.fn()
}))
it('shows the secret URL once and navigates to the independent endpoint ID', async () => {
  vi.mocked(createWebhookAction).mockResolvedValue(
    actionOk({
      endpoint,
      capability: 'server-issued-test-capability'
    })
  )
  render(<CreateWebhookDialog />)
  fireEvent.click(screen.getByRole('button', { name: 'Create webhook' }))
  const create = await screen.findByRole('dialog', { name: 'Create webhook' })
  fireEvent.change(within(create).getByLabelText('Name', { exact: false }), { target: { value: 'Release' } })
  const submit = within(create).getByRole('button', { name: 'Create webhook' })
  fireEvent.click(within(create).getByRole('checkbox', { name: 'POST' }))
  expect(submit).toBeDisabled()
  fireEvent.click(within(create).getByRole('checkbox', { name: 'PATCH' }))
  fireEvent.change(within(create).getByLabelText('Expires at'), { target: { value: '2090-06-10T12:30' } })
  fireEvent.click(submit)
  expect(createWebhookAction).toHaveBeenCalledWith({
    name: 'Release',
    allowedMethods: ['PATCH'],
    expiresAt: new Date('2090-06-10T12:30').toISOString()
  })
  const reveal = await screen.findByRole('dialog', { name: 'Copy webhook URL' })
  expect(within(reveal).getByText(window.location.origin + '/hooks/server-issued-test-capability')).toBeVisible()
  expect(within(reveal).queryByRole('link')).toBeNull()
  fireEvent.click(within(reveal).getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(screen.queryByText(/server-issued-test-capability/)).toBeNull())
  expect(push).toHaveBeenCalledWith('/automations/webhooks/public-id')
})

it('reveals the rotated URL after confirmation and clears it on dismissal', async () => {
  vi.mocked(rotateWebhookAction).mockResolvedValue(actionOk({ endpoint, capability: 'replacement' }))
  render(
    <EndpointActions
      endpoint={endpoint}
      enabled
    />
  )
  const trigger = screen.getByRole('button', { name: 'Webhook actions' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rotate URL' }))
  const confirm = await screen.findByRole('dialog', { name: 'Rotate URL?' })
  fireEvent.click(within(confirm).getByRole('button', { name: 'Rotate URL' }))
  const reveal = await screen.findByRole('dialog', { name: 'Copy webhook URL' })
  expect(reveal).toHaveTextContent(window.location.origin + '/hooks/replacement')
  fireEvent.click(within(reveal).getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(screen.queryByText(/hooks\/replacement/)).toBeNull()
})
it('offers manual copying when clipboard access fails and reports an unavailable legacy link', async () => {
  vi.mocked(copyWebhookLinkAction)
    .mockResolvedValueOnce(actionOk({ deliveryPath: '/hooks/existing' }))
    .mockResolvedValueOnce(actionError({ message: 'Rotate its URL once.' }))
  render(
    <EndpointActions
      endpoint={endpoint}
      enabled
    />
  )
  const copy = screen.getByRole('button', { name: 'Copy link' })
  fireEvent.click(copy)
  const dialog = await screen.findByRole('dialog', { name: 'Copy webhook URL' })
  expect(dialog).toHaveTextContent(window.location.origin + '/hooks/existing')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
  fireEvent.click(copy)
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Something went wrong.', detail: 'Rotate its URL once.' })
    )
  )
})
it('keeps listener removal accessible from the compact trigger', async () => {
  render(
    <RemoveListener
      compact
      endpointId='one'
      listenerId='two'
      name='Release'
    />
  )
  const trigger = screen.getByRole('button', { name: 'Remove listener' })
  fireEvent.click(trigger)
  const dialog = await screen.findByRole('dialog', { name: 'Remove listener?' })
  expect(dialog).toHaveTextContent('Release')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(trigger).toHaveFocus())
})

it('starts clipboard writes during the gesture while the authorized URL is pending', async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true })
  const textItems: Promise<Blob>[] = []
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(values: Record<string, Promise<Blob>>) {
        textItems.push(values['text/plain'])
      }
    }
  )
  try {
    const response = Promise.withResolvers<Awaited<ReturnType<typeof copyWebhookLinkAction>>>()
    vi.mocked(copyWebhookLinkAction).mockReturnValueOnce(response.promise)
    render(
      <EndpointActions
        endpoint={endpoint}
        enabled
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(write).toHaveBeenCalledOnce()
    response.resolve(actionOk({ deliveryPath: '/hooks/selected' }))
    const result = await textItems[0]
    expect(await result.text()).toBe(window.location.origin + '/hooks/selected')
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Webhook link copied', variant: 'success' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
    vi.unstubAllGlobals()
  }
})
it('keeps cleanup actions available when workflows are disabled', async () => {
  render(
    <EndpointActions
      endpoint={endpoint}
      enabled={false}
    />
  )
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Webhook actions' }))
  expect(await screen.findByRole('menuitem', { name: 'Rotate URL' })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.queryByRole('menuitem', { name: 'Rename webhook' })).toBeNull()
  expect(screen.getByRole('menuitem', { name: 'Delete webhook' })).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: 'Disable webhook' })).not.toHaveAttribute('aria-disabled', 'true')
})
