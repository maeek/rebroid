import { fullPermissions } from '@/shared/permissions/permissions'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'
import type { ActionResult } from '@/shared/actions/action-result'
import type { VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

type HostReadStatus = VirtualMachineList['hosts'][number]
type AccountContext = Awaited<ReturnType<typeof getCurrentUserContext>>

/** An account that may do everything but is not an administrator, without limits. */
export const accountContext = ({
  quotas,
  ...overrides
}: Partial<Omit<AccountContext, 'quotas'>> & { quotas?: Partial<AccountContext['quotas']> } = {}): AccountContext => ({
  ownerUserId: 'user-1',
  groupIds: [],
  isPlatformAdmin: false,
  permissions: fullPermissions,
  quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null, ...quotas },
  ...overrides
})

/** A connected host. */
export const virtualMachineHostStatus = (overrides: Partial<HostReadStatus> = {}): HostReadStatus => ({
  hostId: 'lab-1',
  name: 'Lab',
  kind: 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null,
  ...overrides
})

/** A running machine of `accountContext` on `virtualMachineHostStatus`. */
export const machineSummary = (overrides: Partial<VirtualMachineSummary> = {}): VirtualMachineSummary => ({
  hostId: 'lab-1',
  uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
  name: 'build',
  state: 'running',
  stateReason: 'booted',
  vcpus: 2,
  memoryBytes: 1024,
  firmware: null,
  osIcon: null,
  autostart: false,
  persistent: true,
  restartNeeded: false,
  ownerUserId: 'user-1',
  tags: [],
  note: '',
  displayName: null,
  icon: null,
  ...overrides
})

/** The result of the only item of a bulk action. */
export const onlyResult = async <Value>(request: Promise<ActionResult<ActionResult<Value>[]>>) => {
  const outcome = await request
  if (!outcome.ok || outcome.data.length !== 1) throw new Error('Expected one result')
  return outcome.data[0]
}
