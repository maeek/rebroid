import type { PermissionId } from '@/shared/permissions/permissions'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

/** A step that works on a kind of machine, but that the account may not use there without these permissions. */
export interface RefusedStep {
  uses: string
  kind: WorkflowTargetKind
  missing: readonly PermissionId[]
}
