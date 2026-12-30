'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { BusyMachine } from '@/shared/contracts/busy-machine'

/** What holds a machine, in a few words, and in full with the workflow's name where the account may know it. */
export const useMachineRunText = () => {
  const t = useTranslations('sharedUi.machineRunMark')
  return ({ run }: Pick<BusyMachine, 'run'>) => {
    const label = t(run ? `label.${run.driver}` : 'label.other')
    return { label, full: run?.workflowName ? t('named', { name: run.workflowName }) : label }
  }
}

/**
 * Marks a machine that a workflow, an AI assistant or the AI agent uses now, beside its state. It shows nothing for
 * any other machine, so every place that shows a state can have it.
 */
export const MachineRunMark = ({
  machine,
  variant = 'label',
  linked = false,
  className
}: {
  machine: WorkflowMachineRef | null | undefined
  /** `icon` is a labelled mark for places without room for the words. */
  variant?: 'label' | 'icon'
  /** Opens the run. Leave it out inside another link. */
  linked?: boolean
  className?: string
}) => {
  const textOf = useMachineRunText()
  const busy = useBusyMachine(machine)
  if (!busy) return null
  const { label, full } = textOf(busy)
  const Icon = resourceIcons.workflow
  const icon = (
    <Icon
      aria-hidden
      className='size-3.5 shrink-0'
    />
  )
  if (variant === 'icon')
    return (
      <span
        role='img'
        aria-label={full}
        title={full}
        className={cn('inline-flex shrink-0 text-info', className)}
      >
        {icon}
      </span>
    )
  const look = cn('inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-info', className)
  const body = (
    <>
      {icon}
      <span className='truncate'>{label}</span>
    </>
  )
  const href = linked ? busy.run?.href : null
  return href ? (
    <Link
      href={href}
      prefetch={false}
      title={full}
      className={cn(focusRingClassName, look, 'rounded-xs hover:underline')}
    >
      {body}
    </Link>
  ) : (
    <span
      title={full}
      className={look}
    >
      {body}
    </span>
  )
}
