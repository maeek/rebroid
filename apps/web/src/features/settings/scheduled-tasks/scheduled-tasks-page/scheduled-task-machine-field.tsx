'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import {
  findSchedulerMachine,
  useSchedulerMachines
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/use-scheduler-machines'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import type { MachineRef } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/schedule-utils'

type Props = {
  value: MachineRef | undefined
  modified: boolean
  onChange: (machine: MachineRef) => void
}

const keyOf = ({ hostId, uuid }: MachineRef) => `${hostId}\n${uuid.toLowerCase()}`

export const ScheduledTaskMachineField = ({ value, modified, onChange }: Props) => {
  const t = useTranslations('settingsScheduledTasks.form.machine')
  const stateT = useTranslations('sharedUi.machineState.state')
  const machines = useSchedulerMachines(true)
  const list = machines.data
  const missing = Boolean(value && list && findSchedulerMachine(list, value).missing)

  const { options, refs } = useMemo(() => {
    const byKey = new Map<string, MachineRef>()
    const hostNames = new Map(list?.hosts.map(host => [host.hostId, host.name]))
    const items = (list?.machines ?? [])
      .map(machine => {
        const ref = { hostId: machine.hostId, uuid: machine.uuid }
        byKey.set(keyOf(ref), ref)
        const label = machine.displayName ?? machine.name
        const host = hostNames.get(machine.hostId) ?? machine.hostId
        const state = stateT(virtualMachineState(machine).labelKey)
        const libvirtName = machine.displayName && machine.displayName !== machine.name ? machine.name : null
        return {
          value: keyOf(ref),
          label,
          description: [libvirtName, host, state].filter(Boolean).join(' · '),
          keywords: [machine.name, machine.uuid, host]
        }
      })
      .toSorted((left, right) => left.label.localeCompare(right.label))
    if (value && missing) {
      byKey.set(keyOf(value), value)
      items.unshift({ value: keyOf(value), label: t('notFound'), description: value.uuid, keywords: [value.uuid] })
    }
    return { options: items, refs: byKey }
  }, [list, missing, stateT, t, value])

  const error = (() => {
    if (machines.isError) return t('loadFailed')
    return missing ? t('missing') : undefined
  })()

  return (
    <FormField
      layout='vertical'
      label={t('label')}
      description={t('description')}
      controlId='scheduled-task-machine'
      modified={modified}
      error={error}
      required
    >
      <SingleSelectCombobox
        options={options}
        value={value ? keyOf(value) : ''}
        disabled={machines.isPending}
        placeholder={machines.isPending ? t('loading') : t('placeholder')}
        onValueChange={key => {
          const ref = refs.get(key)
          if (ref) onChange(ref)
        }}
      />
    </FormField>
  )
}
