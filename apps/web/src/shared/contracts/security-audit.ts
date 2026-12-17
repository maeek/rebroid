import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type SecurityAudit = OrchestratorApiSchemas['SecurityAuditDto']
export type SecurityAuditCheck = OrchestratorApiSchemas['SecurityAuditCheckDto']
export type SecurityAuditCheckId = SecurityAuditCheck['id']
export type SecurityAuditStatus = SecurityAuditCheck['status']
