import { useId, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { DisclosureChevron, disclosureTriggerClassName } from '@/components/ui/disclosure'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import {
  SegmentedControl,
  SegmentedControlPlaceholder,
  type SegmentedControlOption
} from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { AccessStrip, type AccessMark } from './access-strip'
import { areaIcons, type PageAreaId } from './assistant-areas-model'

/** One area: what it comes to, its level, and what is in it once it is open. */
export const AreaRow = <Level extends string>({
  id,
  summary,
  marks,
  level,
  options,
  onLevelChange,
  open,
  onToggle,
  featureOff = false,
  limited = false,
  modified,
  disabled,
  loading,
  children
}: {
  id: PageAreaId
  summary: string
  marks: readonly AccessMark[]
  /** A level that is none of the options leaves each of them unchosen. */
  level: Level | 'custom'
  options: readonly SegmentedControlOption<Level>[]
  onLevelChange: (level: Level) => void
  open: boolean
  onToggle: () => void
  featureOff?: boolean
  /** The summary says why some of the levels cannot be chosen. */
  limited?: boolean
  modified: boolean
  disabled: boolean
  loading: boolean
  children: ReactNode
}) => {
  const t = useTranslations('settingsAssistants')
  const contentId = useId()
  const Icon = areaIcons[id]
  const name = t(`area.${id}.name`)
  return (
    <section
      aria-label={name}
      data-area={id}
      className='min-w-0'
    >
      <div className='grid items-center gap-x-6 gap-y-3 px-6 py-3.5 @max-[40rem]/assistants:px-4 @min-[40rem]/assistants:grid-cols-[minmax(0,1fr)_auto]'>
        <h2 className='min-w-0'>
          <button
            type='button'
            disabled={loading}
            aria-expanded={open}
            aria-controls={open ? contentId : undefined}
            className={cn(
              'touch-control flex w-full min-w-0 items-center gap-3 rounded-control text-start',
              disclosureTriggerClassName
            )}
            onClick={onToggle}
          >
            <DisclosureChevron
              open={open}
              direction='right'
              className='size-4 text-foreground-muted'
            />
            <Icon className='size-5 shrink-0 text-foreground-muted' />
            <span className='grid min-w-0 gap-0.5'>
              <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium touch:text-base'>
                <DraftFieldLabel modified={modified}>{name}</DraftFieldLabel>
                {featureOff ? <Badge>{t('featureOff')}</Badge> : null}
              </span>
              {loading ? (
                <Skeleton
                  as='span'
                  className='h-4 w-56 max-w-full'
                />
              ) : (
                <span
                  id={`${contentId}-summary`}
                  className='text-xs/5 text-foreground-muted touch:text-sm/5'
                >
                  {summary}
                </span>
              )}
            </span>
          </button>
        </h2>
        <div className='flex min-w-0 items-center gap-5 @max-[40rem]/assistants:ps-7'>
          <AccessStrip
            marks={marks}
            className='w-18 @max-[54rem]/assistants:hidden'
          />
          <div className='flex min-w-0 @min-[40rem]/assistants:min-w-66 @min-[40rem]/assistants:justify-end'>
            {loading ? (
              <SegmentedControlPlaceholder options={options} />
            ) : (
              <SegmentedControl<Level | 'custom'>
                size='sm'
                aria-label={t('level.label', { area: name })}
                aria-describedby={limited ? `${contentId}-summary` : undefined}
                value={level}
                options={options}
                disabled={disabled}
                onValueChange={next => {
                  if (next !== 'custom') onLevelChange(next)
                }}
              />
            )}
          </div>
        </div>
      </div>
      {open ? (
        <div
          id={contentId}
          className='grid min-w-0 gap-3 px-6 pb-4 @max-[40rem]/assistants:px-4 @min-[40rem]/assistants:ps-21'
        >
          {children}
        </div>
      ) : null}
    </section>
  )
}
