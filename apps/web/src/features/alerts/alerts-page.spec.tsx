import { alertKinds, alertRuleDefinitions } from '@rebroid/core/contracts/alert-values'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import { testAlertDestinationAction } from '@/server/orchestrator/alerts/actions'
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
  openToAll: false,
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

beforeEach(() => vi.resetAllMocks())

describe('the list', () => {
  it('says that nobody is told while no destination is on', () => {
    show('', { destinations: [{ ...phone, enabled: false }] })
    expect(screen.getByText('Alerts are only shown here')).toBeInTheDocument()
  })
})

describe('the destinations', () => {
  it('shows a test message that was refused', async () => {
    vi.mocked(testAlertDestinationAction).mockResolvedValue(
      actionOk({ ...phone, problem: { code: 'refused', status: 403 } })
    )
    show('/destinations')
    expect(within(row('My phone')).getByText('Working')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send a test message to My phone' }))
    expect(await screen.findByText('Failing')).toBeInTheDocument()
  })
})
