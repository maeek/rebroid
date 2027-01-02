import { SecurityAuditPageClient } from '@/features/platform/pages/security-audit/page-client'
import { ConsoleShellPreview } from '@/features/shell/components/console-shell-preview'
import type { SecurityAudit } from '@/shared/contracts/security-audit'

const audit: SecurityAudit = {
  checkedAt: '2026-12-18T12:00:00.000Z',
  checks: [
    { id: 'container_profile', status: 'review', observed: 'restricted' },
    { id: 'container_security_options', status: 'in_place', observed: null },
    { id: 'device_mappings', status: 'in_place', observed: '/dev/binder' },
    { id: 'cgroup_namespace', status: 'attention', observed: 'host' },
    { id: 'host_gpu', status: 'in_place', observed: 'software' },
    { id: 'engine_seccomp', status: 'in_place', observed: 'name=seccomp,profile=builtin' },
    { id: 'user_namespaces', status: 'review', observed: null },
    { id: 'cgroup_version', status: 'unknown', observed: null },
    { id: 'unprivileged_bpf', status: 'in_place', observed: '2' },
    { id: 'host_virtualization', status: 'unknown', observed: null },
    { id: 'kernel_updates', status: 'review', observed: '6.8.0-45-generic' },
    { id: 'vm_host_key_pinning', status: 'review', observed: '1/2' },
    { id: 'vm_host_key_storage', status: 'in_place', observed: null },
    { id: 'vm_ssh_access', status: 'review', observed: 'rebroid, root' },
    { id: 'vm_console_limits', status: 'in_place', observed: '60 min idle, 8 h, 4 per user' },
    { id: 'workspace_lan_access', status: 'in_place', observed: 'blocked' }
  ],
  hosts: [
    {
      id: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10',
      name: 'rack-2',
      checks: [
        { id: 'cgroup_version', status: 'attention', observed: '1' },
        { id: 'kernel_updates', status: 'review', observed: '6.1.0-31-amd64' },
        { id: 'engine_seccomp', status: 'in_place', observed: 'seccomp' }
      ]
    },
    { id: '0b8f8c1e-54c5-4d0f-8a35-1f3f3c1f7a11', name: 'rack-3', checks: null }
  ]
}

/** The security audit page with a fixed result, since the preview has no orchestrator. */
export const SecurityAuditPreview = () => (
  <ConsoleShellPreview>
    <SecurityAuditPageClient source={{ value: { ok: true, data: audit } }} />
  </ConsoleShellPreview>
)
