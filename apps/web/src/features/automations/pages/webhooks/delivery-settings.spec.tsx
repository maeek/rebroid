import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { updateWebhookSettingsAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionOk } from '@/shared/actions/action-result'
import { DeliverySettings } from './delivery-settings'
import type { WebhookSettings } from '@/shared/contracts/webhooks'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({ updateWebhookSettingsAction: vi.fn() }))

it('preserves an expiry changed in another session when saving only methods', async () => {
  const settings: WebhookSettings = { allowedMethods: ['POST'], expiresAt: null }
  const form = (value: WebhookSettings) => (
    <DeliverySettings endpoint={{ ...value, id: 'hook', name: 'Release', enabled: true, listeners: [] }} />
  )
  vi.mocked(updateWebhookSettingsAction).mockResolvedValue(
    actionOk({ ...settings, id: 'hook', name: 'Release', enabled: true, listeners: [] })
  )
  const { rerender } = render(form(settings))
  const section = within(screen.getByRole('region', { name: 'Webhook details' }))
  fireEvent.click(section.getByRole('checkbox', { name: 'POST' }))
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  fireEvent.click(section.getByRole('checkbox', { name: 'GET' }))
  rerender(form({ ...settings, expiresAt: '2099-12-10T00:00:00.000Z' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() =>
    expect(updateWebhookSettingsAction).toHaveBeenCalledWith({ id: 'hook', settings: { allowedMethods: ['GET'] } })
  )
})
