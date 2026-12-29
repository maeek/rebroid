import type { HostReadStatus, VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

const owner = 'preview-owner'

const previewHost = (hostId: string, overrides: Partial<HostReadStatus> = {}): HostReadStatus => ({
  hostId,
  name: hostId,
  kind: hostId === 'local' ? 'local' : 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: '2026-12-17T14:02:00Z',
  ...overrides
})

const previewMachine = (index: number, overrides: Partial<VirtualMachineSummary>): VirtualMachineSummary => ({
  hostId: 'local',
  uuid: '11111111-2222-4333-8444-' + String(index).padStart(12, '0'),
  name: 'vm-' + index,
  state: 'shutoff',
  stateReason: 'shutdown',
  vcpus: 2,
  memoryBytes: 4 * 1024 ** 3,
  firmware: { type: 'uefi', secureBoot: false },
  autostart: false,
  persistent: true,
  restartNeeded: false,
  ownerUserId: owner,
  tags: [],
  note: '',
  displayName: null,
  icon: null,
  osIcon: null,
  ...overrides
})

/** One virtual machine per state the list tells apart, on a host that answers and one that went quiet. */
export const inventoryPreviewVirtualMachines: VirtualMachineList = {
  hosts: [previewHost('local'), previewHost('lab-2', { state: 'unreachable', stale: true })],
  machines: [
    previewMachine(1, {
      // The machine the page previews open, so its tile and its page are one machine.
      uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
      name: 'ci-runner-01',
      displayName: 'Build server',
      icon: 'ubuntu',
      state: 'running',
      stateReason: 'booted',
      tags: ['ci', 'linux'],
      note: 'Nightly builds'
    }),
    previewMachine(2, { name: 'win11-test', displayName: 'Windows 11 test', icon: 'windows', tags: ['windows'] }),
    previewMachine(3, { name: 'staging-db', state: 'crashed', stateReason: 'panicked', icon: 'server', tags: ['ci'] }),
    previewMachine(4, { name: 'paused-lab', state: 'paused', stateReason: 'user', icon: 'terminal' }),
    previewMachine(5, {
      hostId: 'lab-2',
      name: 'lab-desktop',
      displayName: 'Lab desktop',
      icon: 'debian',
      state: 'running',
      stateReason: 'booted'
    }),
    previewMachine(6, { name: 'guest-kiosk', ownerUserId: 'another-owner', icon: 'desktop' }),
    previewMachine(7, { name: 'unowned-image', ownerUserId: null })
  ]
}
