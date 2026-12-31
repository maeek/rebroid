import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { copyWebhookLinkAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionOk } from '@/shared/actions/action-result'
import { EndpointActions, RemoveListener } from './endpoint-actions'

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
