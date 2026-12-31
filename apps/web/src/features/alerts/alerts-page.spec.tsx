import { alertKinds, alertRuleDefinitions } from '@rebroid/core/contracts/alert-values'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import {
  deleteAlertDestinationAction,
  saveAlertDestinationAction,
  saveAlertRulesAction,
  testAlertDestinationAction
} from '@/server/orchestrator/alerts/actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AlertsPage } from './alerts-page'
import type { Alert, AlertDestination, AlertRule, Alerts } from '@/shared/contracts/alerts'

const navigation = vi.hoisted(() => ({ path: '/admin/system/alerts' }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => navigation.path,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/alerts/actions', () => ({
  deleteAlertDestinationAction: vi.fn(),
  saveAlertDestinationAction: vi.fn(),
  saveAlertRulesAction: vi.fn(),
  testAlertDestinationAction: vi.fn()
}))

const cpu: Alert = {
  id: 'cpu',
  kind: 'host.cpu',
  hostId: 'local',
  hostName: null,
  target: null,
  targetId: null,
  reason: null,
  value: 97.4,
  limit: 90,
  minutes: 10,
  startedAt: '2026-12-29T10:00:00.000Z',
  endedAt: null
}
const database: Alert = {
  ...cpu,
  id: 'db',
  kind: 'container.failed',
  hostId: 'nas-id',
  hostName: 'nas',
  target: 'db',
  targetId: 'c1',
  reason: 'exited',
  value: 1,
  limit: null,
  minutes: null,
  endedAt: '2026-12-29T10:30:00.000Z'
}
const phone: AlertDestination = {
  id: 'phone',
  name: 'My phone',
  type: 'ntfy',
  enabled: true,
  server: 'ntfy.example.com',
  lastSentAt: '2026-12-29T10:00:00.000Z',
  problem: null,
  createdAt: '2026-12-29T09:00:00.000Z'
}
const rules: AlertRule[] = alertKinds.map(kind => ({
  kind,
  enabled: true,
  limit: alertRuleDefinitions[kind].limit?.default ?? null,
  minutes: alertRuleDefinitions[kind].minutes?.default ?? null
}))

const show = (
  path: '' | '/rules' | '/destinations' = '',
  {
    destinations = [phone],
    alerts = { open: [cpu], ended: [database] }
  }: { destinations?: AlertDestination[]; alerts?: Alerts } = {}
) => {
  navigation.path = `/admin/system/alerts${path}`
  vi.mocked(getBff).mockResolvedValue(alerts)
  return render(
    <QueryClientWrapper>
      <TooltipProvider>
        <AlertsPage
          alerts={alerts}
          rules={rules}
          destinations={destinations}
        />
      </TooltipProvider>
    </QueryClientWrapper>
  )
}
const row = (name: string) => screen.getAllByRole('row').find(candidate => within(candidate).queryByText(name))!
const choose = async (name: string, action: string) => {
  fireEvent.contextMenu(row(name))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

beforeEach(() => vi.resetAllMocks())

describe('the list', () => {
  it('names what is wrong and links to it, and keeps what ended without a link', () => {
    show()
    const open = within(row('CPU at 97%'))
    expect(open.getByRole('link')).toHaveAttribute('href', '/admin/system/health')
    expect(open.getByText('This host')).toBeInTheDocument()
    expect(open.getByText('Open')).toBeInTheDocument()
    const ended = within(row('db stopped with exit code 1'))
    expect(ended.queryByRole('link')).toBeNull()
    expect(ended.getByText('30m')).toBeInTheDocument()
    expect(screen.queryByText('Alerts are only shown here')).toBeNull()
  })

  it('says that nobody is told while no destination is on', () => {
    show('', { destinations: [{ ...phone, enabled: false }] })
    expect(screen.getByText('Alerts are only shown here')).toBeInTheDocument()
  })
})

describe('the rules', () => {
  const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save/ }))

  it('saves only what was changed', async () => {
    vi.mocked(saveAlertRulesAction).mockImplementation(async changed =>
      actionOk(rules.map(rule => changed.find(({ kind }) => kind === rule.kind) ?? rule))
    )
    show('/rules')
    fireEvent.click(screen.getByRole('switch', { name: 'Lost connection' }))
    fireEvent.change(screen.getAllByRole('spinbutton', { name: 'Over' })[0]!, { target: { value: '80' } })
    save()
    await waitFor(() => expect(saveAlertRulesAction).toHaveBeenCalledOnce())
    expect(saveAlertRulesAction).toHaveBeenCalledWith([
      { kind: 'host.cpu', enabled: true, limit: 80, minutes: 10 },
      { kind: 'host.away', enabled: false, limit: null, minutes: 5 }
    ])
  })

  it('names the bounds of a number and does not save past them', () => {
    show('/rules')
    fireEvent.change(screen.getAllByRole('spinbutton', { name: 'Over' })[0]!, { target: { value: '' } })
    expect(screen.getByText('Enter 1 to 100.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled()
    // Turning the rule off hides the box, so its number goes back to one that can be saved.
    fireEvent.click(screen.getByRole('switch', { name: 'CPU' }))
    expect(screen.getByRole('button', { name: /^Save/ })).toBeEnabled()
  })
})

describe('the destinations', () => {
  it('adds one', async () => {
    vi.mocked(saveAlertDestinationAction).mockResolvedValue(actionOk({ ...phone, id: 'new', name: 'Tablet' }))
    show('/destinations')
    fireEvent.click(screen.getByRole('button', { name: 'Add destination' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }))
    expect(dialog.getByText('Use letters, digits, - and _, at most 64.')).toBeInTheDocument()
    expect(saveAlertDestinationAction).not.toHaveBeenCalled()

    fireEvent.change(dialog.getByRole('textbox', { name: /Name/ }), { target: { value: 'Tablet' } })
    fireEvent.change(dialog.getByRole('textbox', { name: /Topic/ }), { target: { value: 'my-topic' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveAlertDestinationAction).toHaveBeenCalledWith({
      id: null,
      name: 'Tablet',
      enabled: true,
      target: { type: 'ntfy', server: 'https://ntfy.sh', topic: 'my-topic', token: '' }
    })
    expect(row('Tablet')).toBeInTheDocument()
  })

  it('keeps the saved address when only the name changes', async () => {
    vi.mocked(saveAlertDestinationAction).mockResolvedValue(actionOk({ ...phone, name: 'Work phone' }))
    show('/destinations')
    await choose('My phone', 'Edit')
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('Messages go to ntfy at ntfy.example.com.')).toBeInTheDocument()
    fireEvent.change(dialog.getByRole('textbox', { name: /Name/ }), { target: { value: 'Work phone' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(saveAlertDestinationAction).toHaveBeenCalledWith({ id: 'phone', name: 'Work phone', enabled: true })
    )
  })

  it('shows a test message that was refused', async () => {
    vi.mocked(testAlertDestinationAction).mockResolvedValue(
      actionOk({ ...phone, problem: { code: 'refused', status: 403 } })
    )
    show('/destinations')
    expect(within(row('My phone')).getByText('Working')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send a test message to My phone' }))
    expect(await screen.findByText('Failing')).toBeInTheDocument()
  })

  it('removes one after a question', async () => {
    vi.mocked(deleteAlertDestinationAction).mockResolvedValue(actionOk(undefined))
    show('/destinations')
    await choose('My phone', 'Remove')
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('No destinations')).toBeInTheDocument()
    expect(deleteAlertDestinationAction).toHaveBeenCalledWith('phone')
  })
})
