import type {
  VirtualMachineHost,
  VirtualMachineHostEnrolment,
  VirtualMachineHostPublicKey
} from '@/shared/contracts/virtual-machines'

export const localHost: VirtualMachineHost = {
  id: 'local',
  name: 'This server',
  kind: 'local',
  enabled: true,
  agent: null,
  openEnrolment: null,
  ssh: null,
  state: {
    state: 'connected',
    since: '2026-12-17T08:00:00Z',
    info: { hostname: 'rebroid', libvirtVersion: '10.2.0', qemuVersion: '8.2.0', kvm: true }
  }
}

export const connectedState: VirtualMachineHost['state'] = {
  state: 'connected',
  since: '2026-12-17T09:30:00Z',
  info: { hostname: 'kvm1', libvirtVersion: '9.0.0', qemuVersion: '7.2.0', kvm: false }
}

/** A host with an agent. Its agent data exists only while it is connected, as in the API. */
export const agentHost = (
  id: string,
  state: VirtualMachineHost['state'],
  overrides: Partial<VirtualMachineHost> = {}
): VirtualMachineHost => ({
  id,
  name: id,
  kind: 'agent',
  enabled: state.state !== 'disabled',
  agent: state.state === 'connected' ? { version: '0.9.0', address: '192.0.2.10', duplicate: null } : null,
  openEnrolment: state.state === 'not-enrolled' ? { refusal: null } : null,
  ssh: null,
  state,
  ...overrides
})

/** The command that starts an agent, as the orchestrator shows it before there is a token. */
export const agentCommand = `docker pull ghcr.io/maeek/rebroid/host-agent:latest && {
  { docker stop rebroid-host-agent; docker rm rebroid-host-agent; } >/dev/null 2>&1
  docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 30 \\
    --read-only --tmpfs /tmp --security-opt no-new-privileges \\
    -v rebroid-host-agent:/var/lib/rebroid-agent \\
    -v /var/run/libvirt:/var/run/libvirt \\
    -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \\
    -e REBROID_AGENT_TOKEN=<token> \\
    ghcr.io/maeek/rebroid/host-agent:latest
}`

export const hostEnrolment = (
  expiresAt = new Date(Date.now() + 15 * 60_000).toISOString()
): VirtualMachineHostEnrolment => ({
  command: "docker run -d --name rebroid-host-agent --restart unless-stopped rebroid/host-agent 'example-command'",
  expiresAt
})

/** A host Rebroid reaches over SSH. */
export const sshHost = (
  id: string,
  state: VirtualMachineHost['state'],
  ssh: Partial<NonNullable<VirtualMachineHost['ssh']>> = {},
  name = id
): VirtualMachineHost => ({
  id,
  name,
  kind: 'ssh',
  enabled: state.state !== 'disabled',
  agent: null,
  openEnrolment: null,
  ssh: {
    address: `${id}.example.com`,
    port: 22,
    username: 'root',
    pinnedFingerprint: 'SHA256:pinned',
    presentedFingerprint: null,
    keyAuthorized: false,
    ...ssh
  },
  state
})

export const hostKey: VirtualMachineHostPublicKey = {
  publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA rebroid',
  authorizedKey: 'restrict,port-forwarding,command="virt-ssh-helper" ssh-ed25519 AAAAC3 rebroid',
  suggestedSshdConfig: 'Match User root\n  PermitTTY no',
  pending: false
}
