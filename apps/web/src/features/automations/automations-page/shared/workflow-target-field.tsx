'use client'

import type { ReactNode } from 'react'
import { useQuery, type QueryKey, type UseQueryResult } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Notice, type NoticeRetry } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { workflowMachineKey, workflowMachineKinds } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { workflowMachineArtwork } from '@/shared/ui/automation/workflow-machine'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { WorkflowRunMachine, WorkflowRunTargets } from '@/shared/contracts/automation'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

/** Fresh machines to run a workflow on; never cached between dialogs. */
export const useWorkflowRunTargets = (queryKey: QueryKey) =>
  useQuery({
    queryKey,
    queryFn: ({ signal }) => getBff<WorkflowRunTargets>('/api/bff/automations/run-targets', signal),
    staleTime: 0,
    gcTime: 0,
    retry: false
  })

const kindCanRun = ({ kind }: WorkflowRunMachine, runsOn: readonly WorkflowTargetKind[]) =>
  runsOn.includes(workflowMachineKinds[kind].target)

/** Whether a workflow that runs on these kinds can run on the machine now. */
export const canRunOnMachine = (machine: WorkflowRunMachine, runsOn: readonly WorkflowTargetKind[]) =>
  !machine.unowned && kindCanRun(machine, runsOn)

/**
 * The machine field of a run dialog: the load failure with a retry, a loading line, `unavailable` when set, `empty`
 * when there are no machines, and otherwise the machines grouped by kind. One that cannot run the workflow stays in
 * the list, disabled, with the reason. When only the virtual machines could not be read, it says so beside the rest.
 */
export function WorkflowTargetField({
  options,
  runsOn,
  value,
  onValueChange,
  unavailable,
  empty
}: {
  options: UseQueryResult<WorkflowRunTargets>
  runsOn: readonly WorkflowTargetKind[]
  value: string
  onValueChange: (value: string) => void
  unavailable?: ReactNode
  empty: ReactNode
}) {
  const t = useTranslations('automationWorkflows')
  const failureText = useFailureText()
  const targets = options.data?.targets ?? []
  const retry: NoticeRetry = {
    onRetry: () => void options.refetch(),
    label: t('targetField.retry'),
    variant: 'outline',
    placement: 'body'
  }
  if (options.error)
    return (
      <Notice
        tone='warning'
        title={t('targetField.loadFailed')}
        description={failureText.message(options.error)}
        retry={retry}
      />
    )
  if (options.isPending) return <p role='status'>{t('targetField.loading')}</p>
  if (unavailable) return unavailable
  const virtualMachinesFailed =
    options.data.virtualMachinesUnavailable && runsOn.includes('virtual-machine') ? (
      <Notice
        tone='warning'
        title={t('targetField.virtualMachinesFailed')}
        retry={retry}
      />
    ) : null
  if (!targets.length) return virtualMachinesFailed ?? empty

  const groups: Record<MachineKindId, string> = {
    android: t('inventory.managed'),
    'virtual-machine': t('inventory.virtualMachines'),
    external: t('inventory.external')
  }
  const description = (machine: WorkflowRunMachine) => {
    if (!kindCanRun(machine, runsOn))
      return t('targetField.cannotRun', { kind: machine.kind === 'virtual-machine' ? 'virtualMachine' : 'device' })
    if (machine.unowned) return t('targetField.noOwner')
    return machine.description ?? machine.id
  }
  const kinds = Object.keys(machineKinds) as MachineKindId[]
  // An owner does not help a machine that could not run the steps anyway.
  const unowned = targets.filter(machine => machine.unowned && kindCanRun(machine, runsOn)).length
  return (
    <div className='grid gap-2'>
      <FormField
        layout='vertical'
        label={t('targetField.label')}
        required
      >
        <SingleSelectCombobox
          value={value}
          onValueChange={onValueChange}
          placeholder={t('targetField.placeholder')}
          options={kinds.flatMap(kind =>
            targets
              .filter(machine => workflowMachineKinds[machine.kind].listed === kind)
              .map(machine => ({
                value: workflowMachineKey(machine),
                Artwork: workflowMachineArtwork(machine),
                label: machine.name,
                description: description(machine),
                disabled: !canRunOnMachine(machine, runsOn),
                group: groups[kind]
              }))
          )}
        />
      </FormField>
      {virtualMachinesFailed}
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
