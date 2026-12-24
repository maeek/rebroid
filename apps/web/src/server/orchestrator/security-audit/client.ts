import { securityCheckIds } from '@rebroid/core/capabilities/index'
import { z } from 'zod'
import { emptyRequest } from '../request'
import { contractObject } from '../response-schema'
import type { SecurityAudit, SecurityAuditCheck } from '@/shared/contracts/security-audit'

const securityAuditCheckSchema = contractObject<SecurityAuditCheck>()({
  id: z.enum(securityCheckIds),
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
