import { runFailures } from '@rebroid/core/automation/run-failures'
import { render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WebhookEditorPage } from './editor'

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh }) }))
vi.mock('@/hooks/use-toast', () => ({ toast }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  renameWebhookAction: vi.fn(),
  updateWebhookListenerAction: vi.fn()
}))

const noChoices = { targets: [], hostedMachines: [], missing: {}, canStart: false, canSwitchProfile: false }

it('tells one UUID on two hosts apart and says why a machine took no run', () => {
  const target = (hostId: string) => ({ kind: 'virtual-machine' as const, hostId, uuid: 'uuid' })
  const machine = (hostId: string) => ({
    kind: 'virtual-machine' as const,
    hostId,
    hostName: `Host ${hostId}`,
    id: 'uuid',
    name: `Build server (Host ${hostId})`,
    icon: null
  })
  const listener = (hostId: string) => ({
    id: `on-${hostId}`,
    workflowId: `workflow-${hostId}`,
    targetDeviceId: 'uuid',
    target: target(hostId),
    startPolicy: 'require-running' as const,
    revision: 1,
    mappings: {},
    configuredSecrets: []
  })
  const outcome = (hostId: string, reason?: string) => ({
    listenerId: `on-${hostId}`,
    workflowId: `workflow-${hostId}`,
    targetDeviceId: 'uuid',
    target: target(hostId),
    status: 'unavailable' as const,
    reason
  })
  render(
    <WebhookEditorPage
      endpoint={{
        id: 'hook',
        name: 'Release',
        enabled: true,
        expiresAt: null,
        allowedMethods: ['POST'],
        listeners: ['lab', 'attic', 'gone'].map(listener)
      }}
      workflows={[]}
      choices={noChoices}
      machines={['lab', 'attic'].map(machine)}
      deliveries={[
        {
          id: 'delivery',
          createdAt: '2026-03-19T13:00:00Z',
          outcomes: [outcome('attic', runFailures.hostAway), outcome('gone', runFailures.virtualMachineLost)]
        }
      ]}
      canRun={false}
      enabled
    />
  )
  const listeners = within(screen.getByRole('region', { name: 'Listeners' }))
  for (const host of ['lab', 'attic']) {
    const row = within(listeners.getByRole('row', { name: new RegExp(`workflow-${host}`) }))
    expect(row.getByRole('link', { name: `Build server (Host ${host})` })).toHaveAttribute(
      'href',
      `/machines/vm/${host}/uuid`
    )
  }
  expect(within(listeners.getByRole('row', { name: /workflow-gone/ })).getByText('uuid')).toBeVisible()
  const deliveries = within(screen.getByRole('region', { name: 'Recent deliveries' }))
  expect(deliveries.getByRole('link', { name: 'Build server (Host attic)' })).toHaveAttribute(
    'href',
    '/machines/vm/attic/uuid'
  )
  expect(deliveries.getByText('The host of the virtual machine was not connected.')).toBeVisible()
  expect(deliveries.getByText(/^The virtual machine was deleted, or it no longer belongs to you\.$/)).toBeVisible()
})
