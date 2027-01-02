import type { AgentCommands } from './agent-command'
import type {
  VirtualMachineAgentCommand,
  VirtualMachineHost,
  VirtualMachineHostEnrolment,
  VirtualMachineHostPublicKey
} from '@/shared/contracts/virtual-machines'

export const localHost: VirtualMachineHost = {
  id: 'local',
  name: 'This server',
  kind: 'local',
  enabled: true,
  virtualMachines: true,
  docker: true,
  remoteDesktops: false,
  agent: null,
  openEnrolment: null,
  color: 'blue',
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
  virtualMachines: true,
  docker: true,
  remoteDesktops: false,
  agent: state.state === 'connected' ? { version: '0.9.0', address: '192.0.2.10', duplicate: null } : null,
  openEnrolment: state.state === 'not-enrolled' ? { refusal: null } : null,
  color: 'teal',
  ssh: null,
  state,
  ...overrides
})

const agentCommandWith = (token: string, docker = false, libvirt = true): VirtualMachineAgentCommand => ({
  command: `docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \\
  --network host \\
  -v rebroid-host-agent:/var/lib/rebroid-agent \\
${libvirt ? '  -v /var/run/libvirt:/var/run/libvirt \\\n  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \\\n  -v /dev/dri:/dev/dri \\\n' : ''}${docker ? '  -v /var/run/docker.sock:/var/run/docker.sock \\\n' : ''}${libvirt ? "  --device-cgroup-rule 'c 226:* rw' \\\n" : ''}  -e REBROID_AGENT_TOKEN=${token} \\
  ghcr.io/maeek/rebroid/host-agent:latest`,
  compose: `services:
  rebroid-host-agent:
    image: ghcr.io/maeek/rebroid/host-agent:latest
    container_name: rebroid-host-agent
    restart: unless-stopped
    stop_grace_period: 90s
    network_mode: host
    environment:
      REBROID_AGENT_TOKEN: ${token}
    volumes:
      - rebroid-host-agent:/var/lib/rebroid-agent
${libvirt ? '      - /var/run/libvirt:/var/run/libvirt\n      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro\n      - /dev/dri:/dev/dri\n' : ''}${docker ? '      - /var/run/docker.sock:/var/run/docker.sock\n' : ''}${libvirt ? "    device_cgroup_rules: ['c 226:* rw']\n" : ''}volumes:
  rebroid-host-agent:
`
})

/** What the orchestrator shows before there is a token. */
const agentCommand = agentCommandWith('<token>')
const dockerAgentCommand = agentCommandWith('<token>', true)
export const agentCommands: AgentCommands = {
  virtualMachines: agentCommand,
  docker: agentCommandWith('<token>', true, false),
  both: dockerAgentCommand
}

export const hostEnrolment = (
  expiresAt = new Date(Date.now() + 15 * 60_000).toISOString()
): VirtualMachineHostEnrolment => ({ ...agentCommandWith('example-token'), expiresAt })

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
  virtualMachines: true,
  docker: true,
  remoteDesktops: false,
  agent: null,
  openEnrolment: null,
  color: 'violet',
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
