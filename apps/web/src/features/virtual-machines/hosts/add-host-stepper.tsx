'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

export type AddHostStep = 'details' | 'agent' | 'authorize' | 'connect'
export type AddedHostKind = Exclude<VirtualMachineHost['kind'], 'local'>

const stepsOf: Record<AddedHostKind, readonly AddHostStep[]> = {
  agent: ['details', 'agent'],
  ssh: ['details', 'authorize', 'connect']
}

/** The steps of adding one kind of host, with the current one marked for assistive technology. */
export const AddHostStepper = ({ kind, current }: { kind: AddedHostKind; current: AddHostStep }) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const steps = stepsOf[kind]
  const index = steps.indexOf(current)
  return (
    <nav aria-label={t('stepsLabel')}>
      <p className='sr-only'>
        {t('stepOf', { current: String(index + 1), total: String(steps.length), name: t(`steps.${current}`) })}
      </p>
      <ol
        aria-hidden='true'
        className='flex min-w-0 items-center gap-2 text-xs'
      >
        {steps.map((step, position) => (
          <li
            key={step}
            data-step={step}
            data-current={step === current || undefined}
            className={cn(
              'flex min-w-0 items-center gap-2',
              step === current ? 'font-medium text-foreground' : 'text-foreground-muted',
              step !== current && 'max-sm:hidden'
            )}
          >
            <span
              className={cn(
                'grid size-5 shrink-0 place-items-center rounded-full border text-[0.6875rem] tabular-nums',
                step === current ? 'border-primary bg-primary text-primary-foreground' : 'border-surface-border',
                position < index && 'border-success/40 bg-success/12 text-success'
              )}
            >
              {position + 1}
            </span>
            <span className='truncate'>{t(`steps.${step}`)}</span>
            {position < steps.length - 1 ? (
              <span
                aria-hidden='true'
                className='h-px w-6 shrink-0 bg-surface-border max-sm:hidden'
              />
            ) : null}
          </li>
        ))}
      </ol>
    </nav>
  )
}
