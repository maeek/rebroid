import type { SecurityCheckId } from '@rebroid/core/capabilities/index'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type SecurityAuditCheckId = SecurityCheckId
export type SecurityAuditCheck = Omit<OrchestratorApiSchemas['SecurityAuditCheckDto'], 'id'> & {
  id: SecurityAuditCheckId
}
export type SecurityAudit = Omit<OrchestratorApiSchemas['SecurityAuditDto'], 'checks'> & {
  checks: SecurityAuditCheck[]
}
export type SecurityAuditStatus = SecurityAuditCheck['status']
