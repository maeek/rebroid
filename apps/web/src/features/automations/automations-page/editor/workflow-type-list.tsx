import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { workflowTypeIcons } from './workflow-type-icons'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** What an empty workflow can run on. Each row opens the editor for it. */
export const WorkflowTypeList = ({ types }: { types: readonly WorkflowMachineType[] }) => {
  const t = useTranslations('automationEditor.chooseType')
  const typeText = useTranslations('sharedUi.machineType')
  return (
    <ul
      aria-label={t('title')}
      className={cn(panelSurfaceClassName, 'flex flex-1 flex-col gap-0.5 p-1.5')}
    >
      {[...types, 'none' as const].map(type => {
        const TypeIcon = workflowTypeIcons[type]
        const word = type === 'none' ? type : machineTypeWord(type)
        return (
          <li
            key={type}
            className='relative flex min-h-14 flex-1 items-center gap-3 rounded-control px-3 py-2 hover:bg-surface-band-hover/60 motion-safe:transition-colors'
          >
            <TypeIcon
              aria-hidden
              className='size-5 shrink-0 text-foreground-muted'
            />
            <div className='grid min-w-0 gap-0.5'>
              <Link
                href={withQuery(pagePath('/automations/workflows/new'), { type })}
                className='text-sm leading-5 font-medium after:absolute after:inset-0 after:rounded-control focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring touch:text-base/6'
              >
                {typeText('name', { type: word })}
              </Link>
              <p className='text-xs leading-4.5 text-pretty text-foreground-muted touch:text-sm/5'>
                {type === 'none' ? t('noMachine') : typeText('description', { type: word })}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
