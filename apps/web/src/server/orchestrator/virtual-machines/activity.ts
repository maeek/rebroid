import { machineIconKeys } from '@rebroid/core/machines/icons'
import 'server-only'
import { z } from 'zod'
import { recordAuditEventNow } from '@/server/audit/events'
import { auditRetentionCutoff } from '@/server/persistence/audit-model'
import { hasAuditReport } from '@/server/persistence/audit-repository'
import { readUserDisplayNames } from '@/server/persistence/users-repository'
import { getWebSettings } from '@/server/web-settings/store'

const activityActions = [
  'start',
  'shutdown',
  'force-off',
  'reboot',
  'reset',
  'pause',
  'resume',
  'autostart',
  'console-setup',
  'edit-definition',
  'snapshot-create',
  'snapshot-revert',
  'snapshot-delete',
  'tune',
  'disk-resize',
  'block-job',
  'checkpoint-create',
  'checkpoint-delete',
  'backup',
  'job-abort',
  'fs-freeze',
  'fs-thaw',
  'guest-tools-insert',
  'guest-tools-eject',
  'stop',
  'define',
  'undefine',
  'console-opened',
  'create',
  'delete'
] as const

const text = (max: number) => z.string().trim().min(1).max(max)

const virtualMachineReport = z.strictObject({
  reportId: z.uuid(),
  occurredAt: z.iso.datetime({ offset: true }),
  action: z.enum(activityActions),
  actor: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('user'), userId: text(200) }),
    z.strictObject({ kind: z.literal('scheduled_task'), name: text(200) }),
    z.strictObject({ kind: z.literal('outside') })
  ]),
  outcome: z.enum(['success', 'failure']),
  failure: text(100).optional(),
  machine: z.strictObject({
    hostId: text(200),
    hostName: text(200),
    uuid: text(100),
    name: text(200),
    displayName: text(64).optional(),
    icon: z.enum(machineIconKeys).optional()
  }),
  enabled: z.boolean().optional(),
  appliesAt: z.enum(['next-start', 'already']).optional(),
  console: z.strictObject({ control: z.boolean(), clipboard: z.boolean() }).optional(),
  workflow: z.strictObject({ name: text(200), runId: text(200) }).optional()
})

export type VirtualMachineReport = z.infer<typeof virtualMachineReport>

export const parseVirtualMachineReport = (body: unknown) => {
  const parsed = virtualMachineReport.safeParse(body)
  return parsed.success ? parsed.data : null
}

/** The name an event by a change outside Rebroid is stored under; the activity views translate it. */
const outsideActorLabel = 'Outside Rebroid'

const actorOf = ({ actor }: VirtualMachineReport) => {
  if (actor.kind === 'scheduled_task') {
    return { actorUserId: null, actorLabel: actor.name, actorKind: 'scheduled_task' } as const
  }
  if (actor.kind === 'outside') {
    return { actorUserId: null, actorLabel: outsideActorLabel, actorKind: 'outside' } as const
  }
  const label = readUserDisplayNames([actor.userId]).get(actor.userId) ?? actor.userId
  return { actorUserId: actor.userId, actorLabel: label, actorKind: 'user' } as const
}

/**
 * Writes what the orchestrator reports about a virtual machine to the audit log, once: a report that is already
 * there (a retried delivery) or already older than the retention adds nothing. Answers with the current audit
 * retention so the orchestrator can drop what it still holds past it. Throws when the write fails, so the
 * orchestrator keeps the report and sends it again.
 */
export const recordVirtualMachineActivity = async (report: VirtualMachineReport) => {
  const { auditRetentionDays } = await getWebSettings()
  const cutoff = auditRetentionCutoff(auditRetentionDays)
  const occurredAt = new Date(report.occurredAt).toISOString()
  const expired = cutoff !== null && occurredAt < cutoff
  if (!expired && !hasAuditReport('virtual_machine', occurredAt, report.reportId)) {
    const { machine } = report
    await recordAuditEventNow({
      ...actorOf(report),
      occurredAt,
      category: 'virtual_machine',
      action: `virtual_machine.${report.action.replaceAll('-', '_')}`,
      resourceType: 'virtual_machine',
      // The machine page filters by this id; a UUID alone is only unique within one host.
      resourceId: `${machine.hostId}/${machine.uuid}`,
      resourceLabel: machine.name,
      outcome: report.outcome,
      details: {
        reportId: report.reportId,
        hostId: machine.hostId,
        hostName: machine.hostName,
        ...(machine.displayName === undefined ? {} : { displayName: machine.displayName }),
        ...(machine.icon === undefined ? {} : { icon: machine.icon }),
        ...(report.enabled === undefined ? {} : { enabled: report.enabled }),
        ...(report.appliesAt === undefined ? {} : { appliesAt: report.appliesAt }),
        ...(report.console === undefined
          ? {}
          : { control: report.console.control, clipboard: report.console.clipboard }),
        ...(report.workflow === undefined
          ? {}
          : { workflowName: report.workflow.name, workflowRunId: report.workflow.runId }),
        ...(report.failure === undefined ? {} : { failure: report.failure })
      },
      retentionDays: auditRetentionDays
    })
  }
  return { auditRetentionDays }
}
