import type { VirtualMachineHost, VirtualMachineHostPublicKey } from '@/shared/contracts/virtual-machines'

type RemoteOverrides = Partial<NonNullable<VirtualMachineHost['remote']>>

export const localHost: VirtualMachineHost = {
  id: 'local',
  name: 'This server',
  kind: 'local',
  state: {
    state: 'connected',
    since: '2026-12-17T08:00:00Z',
    info: { hostname: 'rebroid', libvirtVersion: '10.2.0', qemuVersion: '8.2.0', kvm: true }
  }
}

export const sshHost = (
  id: string,
  state: VirtualMachineHost['state'],
  remote: RemoteOverrides = {},
  name = id
): VirtualMachineHost => ({
  id,
  name,
  kind: 'ssh',
  state,
  remote: {
    address: `${id}.example.com`,
    port: 22,
    username: 'root',
    enabled: true,
    poolSize: 3,
    pinnedFingerprint: 'SHA256:pinned',
    presentedFingerprint: null,
    keyAuthorized: false,
    ...remote
  }
})

export const connectedState: VirtualMachineHost['state'] = {
  state: 'connected',
  since: '2026-12-17T09:30:00Z',
  info: { hostname: 'lab-1', libvirtVersion: '9.0.0', qemuVersion: '7.2.0', kvm: false }
}

export const hostKey: VirtualMachineHostPublicKey = {
  publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA rebroid',
  authorizedKey: 'restrict,port-forwarding,command="virt-ssh-helper" ssh-ed25519 AAAAC3 rebroid',
  suggestedSshdConfig: 'Match User root\n  PermitTTY no',
  pending: false
}
