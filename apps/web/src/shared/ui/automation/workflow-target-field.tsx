'use client'

import type { ReactNode } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Notice, type NoticeRetry } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { workflowConnectionText } from '@/shared/model/workflows/external-connection'
import { isUnread } from '@/shared/model/workflows/missing-machines'
import { machineTypeWord, workflowMachineKey, workflowMachineKinds } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { workflowMachineArtwork } from './workflow-machine'
import type { MissingMachines, WorkflowRunMachine, WorkflowRunTargets } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** Fresh machines to run a workflow on, for its type or as it is saved; never cached between dialogs. */
export const useWorkflowRunTargets = (wanted: { type: WorkflowMachineType } | { workflow: string } | null) =>
  useQuery({
    queryKey: ['workflow-run-targets', wanted],
    queryFn: ({ signal }) =>
      getBff<WorkflowRunTargets>(`/api/bff/automations/run-targets?${new URLSearchParams(wanted ?? {})}`, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false
  })

/** Undefined or null while the type is not known: no machine can run it yet. */
type KnownType = WorkflowMachineType | null | undefined

const isOfType = ({ kind }: WorkflowRunMachine, type: KnownType) => workflowMachineKinds[kind].type === type

/** Whether a workflow of this type can run on the machine now. One without an owner cannot. */
export const canRunOnMachine = (machine: WorkflowRunMachine, type: KnownType) =>
  !machine.unowned && isOfType(machine, type)

/** Says that the account has no machine of the type. */
export function NoMachines({ type, children }: { type: KnownType; children?: ReactNode }) {
  const t = useTranslations('automationWorkflows.targetField')
  const named = { type: machineTypeWord(type ?? 'android') }
  return (
    <Notice
      title={t('emptyTitle', named)}
      description={t('emptyDescription', named)}
    >
      {children}
    </Notice>
  )
}

const machineRetry = (label: string, onRetry: () => void): NoticeRetry => ({
  onRetry,
  label,
  variant: 'outline',
  placement: 'body'
})

/** Says why the machines of a type are not listed. Trying again helps only where they could not be read. */
function MissingMachinesNotice({
  type,
  reason,
  onRetry
}: {
  type: WorkflowMachineType
  reason: NonNullable<MissingMachines[WorkflowMachineType]>
  onRetry: () => void
}) {
  const t = useTranslations('automationWorkflows.targetField')
  const tFailure = useTranslations('sharedUi.runFailure')
  const named = { type: machineTypeWord(type) }
  const describe = () => {
    if (reason === 'failed') return undefined
    return reason === 'notAllowed'
      ? tFailure('containerDeniedDescription')
      : tFailure('container', { reason, value: 0 })
  }
  return (
    <Notice
      tone={isUnread(reason) ? 'warning' : undefined}
      title={isUnread(reason) ? t('unread', named) : t('emptyTitle', named)}
      description={describe()}
      // Which containers are Rebroid's own depends on how it was started.
      retry={reason === 'failed' || reason === 'engineAway' ? machineRetry(t('retry'), onRetry) : undefined}
    />
  )
}

type MachineFieldProps = {
  type: KnownType
  /** The key of the chosen machine, or empty. */
  value: string
  onValueChange: (value: string) => void
  /** Shown in place of the field when there are no machines of the type. */
  empty: ReactNode
}

/**
 * The machine field of a workflow form: the machines of the workflow's type grouped by kind, or `empty`. One without
 * an owner stays in the list, disabled, with the reason. When the type's machines are missing for a reason, it says so.
 */
export function WorkflowMachineField({
  machines,
  type,
  value,
  onValueChange,
  empty,
  missing,
  onRetry,
  ...field
}: MachineFieldProps & {
  machines: readonly WorkflowRunMachine[]
  missing: MissingMachines
  onRetry: () => void
  field?: string
  description?: ReactNode
  error?: ReactNode
  disabled?: boolean
}) {
  const t = useTranslations('automationWorkflows')
  const tConnection = useTranslations('automationTriggers.options')
  const targets = machines.filter(machine => isOfType(machine, type))
  const reason = type && missing[type]
  const notice = reason ? (
    <MissingMachinesNotice
      type={type}
      reason={reason}
      onRetry={onRetry}
    />
  ) : null
  if (type && !targets.length) return notice ?? empty

  const groups: Record<WorkflowRunMachine['kind'], string> = {
    managed: t('inventory.managed'),
    external: t('inventory.external'),
    container: t('inventory.containers'),
    'virtual-machine': t('inventory.virtualMachines'),
    'container-workspace': t('inventory.containerWorkspaces')
  }
  const describe = (machine: WorkflowRunMachine) => {
    if (machine.unowned) return t('targetField.noOwner')
    const { description = machine.id, connection } = machine
    return connection ? `${description} · ${workflowConnectionText(tConnection, connection)}` : description
  }
  const kinds = Object.keys(groups) as WorkflowRunMachine['kind'][]
  const unowned = targets.filter(machine => machine.unowned).length
  const { disabled, ...formField } = field
  return (
    <div className='grid gap-2'>
      <FormField
        {...formField}
        className='wrap-anywhere'
        layout='vertical'
        label={t('targetField.label')}
        required
      >
        <SingleSelectCombobox
          value={value}
          onValueChange={onValueChange}
          disabled={disabled || !type}
          placeholder={type ? t('targetField.placeholder') : t('targetField.workflowFirst')}
          options={kinds.flatMap(kind =>
            targets
              .filter(machine => machine.kind === kind)
              .map(machine => ({
                value: workflowMachineKey(machine),
                Artwork: workflowMachineArtwork(machine),
                label: machine.name,
                description: describe(machine),
                disabled: machine.unowned,
                group: groups[kind]
              }))
          )}
        />
      </FormField>
      {notice}
      {unowned > 0 ? (
        <p className='text-sm text-foreground-muted'>
          {t.rich('targetField.unowned', {
            count: unowned,
            link: text => <ResourceLink href={pagePath('/admin/virtual-machines/machines')}>{text}</ResourceLink>
          })}
        </p>
      ) : null}
    </div>
  )
}

/** The machine field of a run dialog, which reads its machines: the failure with a retry, a loading line, `unavailable` when set. */
export function WorkflowTargetField({
  options,
  unavailable,
  ...field
}: MachineFieldProps & {
  options: UseQueryResult<WorkflowRunTargets>
  unavailable?: ReactNode
}) {
  const t = useTranslations('automationWorkflows')
  const failureText = useFailureText()
  const refetch = () => void options.refetch()
  if (options.error)
    return (
      <Notice
        tone='warning'
        title={t('targetField.loadFailed')}
        description={failureText.message(options.error)}
        retry={machineRetry(t('targetField.retry'), refetch)}
      />
    )
  if (options.isPending) return <p role='status'>{t('targetField.loading')}</p>
  if (unavailable) return unavailable
  // The type of a handed-over draft is not known until it is read.
  if (!field.type) return null
  return (
    <WorkflowMachineField
      {...field}
      machines={options.data.targets}
      missing={options.data.missing}
      onRetry={refetch}
    />
  )
}
