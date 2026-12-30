'use client'

import type { ReactNode } from 'react'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useBusyMachines } from '@/shared/model/workflows/busy-machines'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'

/**
 * The description of a dialog that asks before a change of machines, with one more line while a run uses one of them
 * and would be disturbed. Without such a run it is the description alone.
 */
export const RunAwareDescription = ({
  machines,
  children
}: {
  machines: readonly (WorkflowMachineRef | null | undefined)[]
  children?: ReactNode
}) => {
  const t = useTranslations('sharedUi.machineRunMark.warning')
  const busy = useBusyMachines(machines)
  const [{ run } = { run: null }] = busy
  const text = () => {
    if (machines.length > 1) return t('several', { count: busy.length })
    if (run?.workflowName) return t('named', { name: run.workflowName })
    return t(run ? run.driver : 'other')
  }
  if (busy.length === 0) return children
  return (
    <>
      {children}
      <span className='mt-3 flex items-start gap-2 text-foreground'>
        <IconAlertTriangle
          aria-hidden
          className='mt-0.5 size-4 shrink-0 text-warning'
        />
        <span>{text()}</span>
      </span>
    </>
  )
}
