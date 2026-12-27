import { securityAuditSchema } from '@rebroid/core/contracts/security-audit'
import { emptyRequest } from '../request'

export const orchestratorSecurityAuditClient = {
  run(signal?: AbortSignal) {
    return emptyRequest('/platform/security-audit', securityAuditSchema, { signal })
  }
}
