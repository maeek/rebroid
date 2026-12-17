import type { BadgeTone } from '@/components/ui/badge'
import type { SecurityAuditCheck, SecurityAuditCheckId, SecurityAuditStatus } from '@/shared/contracts/security-audit'

export const securityAuditGroups = [
  {
    id: 'android',
    checks: ['container_profile', 'container_security_options', 'device_mappings', 'cgroup_namespace', 'host_gpu']
  },
  { id: 'engine', checks: ['engine_seccomp', 'user_namespaces', 'cgroup_version'] },
  { id: 'host', checks: ['unprivileged_bpf', 'host_virtualization', 'kernel_updates'] }
] as const satisfies readonly { id: string; checks: readonly SecurityAuditCheckId[] }[]

export const securityAuditStatusTone: Record<SecurityAuditStatus, BadgeTone> = {
  attention: 'danger',
  review: 'warning',
  unknown: 'neutral',
  in_place: 'success'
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

/** Checks an administrator changes in Android defaults rather than on the host. */
export const securityAuditSettingsHref = '/platform/runtime'
export const securityAuditSettingsChecks: ReadonlySet<SecurityAuditCheckId> = new Set([
  'container_profile',
  'cgroup_namespace'
])

/** What to run on the host to change or inspect a check, shown when it is not in place. Not translated: these are commands. */
export const securityAuditSnippets: Partial<Record<SecurityAuditCheckId, { kind: 'shell'; text: string }>> = {
  cgroup_version: { kind: 'shell', text: 'stat -fc %T /sys/fs/cgroup' },
  engine_seccomp: { kind: 'shell', text: "docker info --format '{{json .SecurityOptions}}'" },
  unprivileged_bpf: {
    kind: 'shell',
    text: [
      "echo 'kernel.unprivileged_bpf_disabled = 2' | sudo tee /etc/sysctl.d/90-rebroid-bpf.conf",
      'sudo sysctl --system'
    ].join('\n')
  },
  kernel_updates: { kind: 'shell', text: 'uname -r' }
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
  kernel_updates: ['review']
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
