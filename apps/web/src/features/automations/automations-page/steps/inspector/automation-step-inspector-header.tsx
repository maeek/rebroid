'use client'

import { useContext, type ReactNode } from 'react'
import { IconFileCode, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { AutomationStepIcon } from '../catalog/automation-command-catalog'
import { useStepText } from '../shared/automation-step-utils'
import type { AutomationStepForm } from '../../editor/builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

export function AutomationStepInspectorHeader({
  step,
  command,
  yamlMode,
  actionControl,
  onToggleYaml,
  onClose
}: {
  step: AutomationStepForm
  command?: AutomationCommand
  yamlMode: boolean
  actionControl?: ReactNode
  onToggleYaml?: () => void
  onClose?: () => void
}) {
  const t = useTranslations('automationSteps.inspector')
  const stepText = useStepText()
  const loading = useContext(FormLoadingContext)
  return (
    <div className='flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-6 pt-6 pb-4 max-sm:px-4 max-sm:pt-4'>
      <div className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3'>
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-control bg-background/70',
            loading ? 'text-foreground-muted' : 'text-primary'
          )}
        >
          <AutomationStepIcon
            step={step}
            className='size-5'
          />
        </span>
        <div className='min-w-0'>
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <h3 className='break-words text-base font-medium'>
              {loading ? (
                <Skeleton
                  as='span'
                  className='block h-6 w-40 max-w-full'
                />
              ) : (
                stepText.title(step, command)
              )}
            </h3>
          </div>
        </div>
      </div>
      <div className='ml-auto flex min-w-0 flex-wrap justify-end gap-1'>
        {step.kind === 'action' && onToggleYaml ? (
          <Button
            type='button'
            variant='ghost'
            size='icon-md'
            aria-label={yamlMode ? t('editVisually') : t('editYaml')}
            onClick={onToggleYaml}
          >
            <IconFileCode className='size-4' />
          </Button>
        ) : null}
        {loading ? null : actionControl}
        {onClose ? (
          <Button
            type='button'
            variant='ghost'
            size='icon-md'
            aria-label={t('close')}
            onClick={onClose}
          >
            <IconX className='size-4' />
          </Button>
        ) : null}
      </div>
    </div>
  )
}
