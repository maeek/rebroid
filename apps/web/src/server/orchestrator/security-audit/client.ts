import { z } from 'zod'
import { emptyRequest } from '../request'
import { contractObject } from '../response-schema'
import type { SecurityAudit, SecurityAuditCheck } from '@/shared/contracts/security-audit'

const securityAuditCheckSchema = contractObject<SecurityAuditCheck>()({
  id: z.enum([
    'container_profile',
    'container_security_options',
    'device_mappings',
    'cgroup_namespace',
    'cgroup_version',
    'engine_seccomp',
    'user_namespaces',
    'unprivileged_bpf',
    'host_virtualization',
    'host_gpu',
    'kernel_updates',
    'vm_host_key_pinning',
    'vm_host_key_storage',
    'vm_ssh_access',
    'vm_console_limits'
  ]),
  status: z.enum(['attention', 'review', 'in_place', 'unknown']),
  observed: z.string().nullable()
})

const securityAuditSchema = contractObject<SecurityAudit>()({
  checkedAt: z.string(),
  checks: z.array(securityAuditCheckSchema)
})

export const orchestratorSecurityAuditClient = {
  run(signal?: AbortSignal) {
    return emptyRequest('/platform/security-audit', securityAuditSchema, { signal })
  }
}
