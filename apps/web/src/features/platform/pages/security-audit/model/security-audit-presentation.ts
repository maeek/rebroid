import { pagePath } from '@/shared/navigation/path'
import type { BadgeTone } from '@/components/ui/badge'
import type { SecurityAuditCheck, SecurityAuditCheckId, SecurityAuditStatus } from '@/shared/contracts/security-audit'
import type { Route } from 'next'

export const securityAuditGroups = [
  {
    id: 'android',
    checks: ['container_profile', 'container_security_options', 'device_mappings', 'cgroup_namespace', 'host_gpu']
  },
  { id: 'engine', checks: ['engine_seccomp', 'user_namespaces', 'cgroup_version'] },
  { id: 'host', checks: ['unprivileged_bpf', 'host_virtualization', 'kernel_updates'] },
  {
    id: 'virtualMachines',
    checks: ['vm_host_key_pinning', 'vm_host_key_storage', 'vm_ssh_access', 'vm_console_limits']
  },
  { id: 'containerWorkspaces', checks: ['workspace_lan_access'] }
] as const satisfies readonly { id: string; checks: readonly SecurityAuditCheckId[] }[]

/** The summary order, most urgent first. */
export const securityAuditStatusOrder: readonly SecurityAuditStatus[] = ['attention', 'review', 'unknown', 'in_place']

/** The fill of each status in the risk bar and its legend. */
export const securityAuditStatusFill: Record<SecurityAuditStatus, string> = {
  attention: 'bg-danger',
  review: 'bg-warning',
  unknown: 'bg-foreground-muted/45',
  in_place: 'bg-success'
}

const statusOrder: Record<SecurityAuditStatus, number> = { attention: 0, review: 1, unknown: 2, in_place: 3 }

/** The checks of each group, most urgent first. Checks the orchestrator did not return are left out. */
export const groupSecurityAuditChecks = (checks: readonly SecurityAuditCheck[]) => {
  const byId = new Map(checks.map(check => [check.id, check]))
  return securityAuditGroups.map(group => ({
    id: group.id,
    checks: group.checks.flatMap(id => byId.get(id) ?? []).sort((a, b) => statusOrder[a.status] - statusOrder[b.status])
  }))
}

export const countSecurityAuditStatuses = (checks: readonly SecurityAuditCheck[]) => {
  const counts: Record<SecurityAuditStatus, number> = { attention: 0, review: 0, unknown: 0, in_place: 0 }
  for (const check of checks) counts[check.status] += 1
  return counts
}

/**
 * How likely each result is to be exploited, as the share of risk it adds on its own. Risks combine as
 * independent chances: score = 100 * (1 - product of (1 - weight)), so each further problem adds less
 * and a measure that is in place adds nothing.
 */
const securityAuditRiskWeights: Record<SecurityAuditStatus, number> = {
  attention: 0.25,
  review: 0.05,
  unknown: 0.03,
  in_place: 0
}

export type SecurityAuditRiskLevel = 'low' | 'moderate' | 'elevated' | 'high'

/** The upper bound (exclusive) of each level; scores from the last bound up are high. */
const riskLevelBounds: readonly [number, SecurityAuditRiskLevel][] = [
  [15, 'low'],
  [35, 'moderate'],
  [60, 'elevated']
]

export const securityAuditRisk = (checks: readonly SecurityAuditCheck[]) => {
  const safe = checks.reduce((product, check) => product * (1 - securityAuditRiskWeights[check.status]), 1)
  const score = Math.round(100 * (1 - safe))
  const level = riskLevelBounds.find(([bound]) => score < bound)?.[1] ?? 'high'
  return { score, level }
}

export const securityAuditRiskTone: Record<SecurityAuditRiskLevel, BadgeTone> = {
  low: 'success',
  moderate: 'warning',
  elevated: 'warning',
  high: 'danger'
}

/** Where an administrator changes a check in the app rather than on the host. */
export const securityAuditSettingsLinks: Partial<
  Record<SecurityAuditCheckId, { href: Route; label: 'android' | 'hosts' }>
> = {
  container_profile: { href: pagePath('/admin/android/defaults'), label: 'android' },
  cgroup_namespace: { href: pagePath('/admin/android/defaults'), label: 'android' },
  vm_host_key_pinning: { href: pagePath('/admin/virtual-machines/hosts'), label: 'hosts' },
  vm_host_key_storage: { href: pagePath('/admin/virtual-machines/hosts'), label: 'hosts' },
  vm_ssh_access: { href: pagePath('/admin/virtual-machines/hosts'), label: 'hosts' }
}

/** What to run on the host to change or inspect a check, shown when it is not in place. Not translated: these are commands. */
export const securityAuditSnippets: Partial<Record<SecurityAuditCheckId, { kind: 'shell' | 'file'; text: string }>> = {
  cgroup_version: { kind: 'shell', text: 'stat -fc %T /sys/fs/cgroup' },
  engine_seccomp: { kind: 'shell', text: "docker info --format '{{json .SecurityOptions}}'" },
  unprivileged_bpf: {
    kind: 'shell',
    text: [
      "echo 'kernel.unprivileged_bpf_disabled = 2' | sudo tee /etc/sysctl.d/90-rebroid-bpf.conf",
      'sudo sysctl --system'
    ].join('\n')
  },
  kernel_updates: { kind: 'shell', text: 'uname -r' },
  vm_ssh_access: {
    kind: 'file',
    text: 'restrict,port-forwarding,from="<rebroid address>",command="virt-ssh-helper qemu:///system" <public key>'
  }
}

/** The statuses each check can report, matching the orchestrator's checks and the messages that describe them. */
export const securityAuditCheckStatuses = {
  container_profile: ['attention', 'review', 'in_place'],
  container_security_options: ['attention', 'in_place'],
  device_mappings: ['attention', 'review', 'in_place'],
  cgroup_namespace: ['attention', 'in_place'],
  host_gpu: ['review', 'in_place'],
  engine_seccomp: ['attention', 'unknown', 'in_place'],
  user_namespaces: ['review', 'unknown', 'in_place'],
  cgroup_version: ['attention', 'unknown', 'in_place'],
  unprivileged_bpf: ['attention', 'unknown', 'in_place'],
  host_virtualization: ['review', 'unknown', 'in_place'],
  kernel_updates: ['review'],
  vm_host_key_pinning: ['attention', 'review', 'in_place'],
  vm_host_key_storage: ['attention', 'in_place'],
  vm_ssh_access: ['review'],
  vm_console_limits: ['review', 'in_place'],
  workspace_lan_access: ['attention', 'in_place']
} as const satisfies Record<SecurityAuditCheckId, readonly SecurityAuditStatus[]>

const containerProfiles = ['privileged', 'restricted', 'hardened', 'unprivileged'] as const

/**
 * The message describing a check's result; a status the check is not known to report gets a generic one.
 * The container profile is described by the profile itself, since its status alone does not say what it allows.
 */
export const securityAuditResultKey = ({ id, status, observed }: SecurityAuditCheck) => {
  if (id === 'container_profile') {
    const profile = containerProfiles.find(candidate => candidate === observed)
    return profile ? `checks.container_profile.profiles.${profile}` : `fallback.${status}`
  }
  return (securityAuditCheckStatuses[id] as readonly SecurityAuditStatus[]).includes(status)
    ? `checks.${id}.${status}`
    : `fallback.${status}`
}
