'use client'

import { useId, type ComponentProps, type ReactNode } from 'react'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'

/** Settings pages read as one full-width column of sections, each with its heading above its rows. */
export const SettingsSections = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('grid w-full min-w-0 gap-8', className)}>{children}</div>
)

export const SettingsSection = ({
  title,
  description,
  summary,
  actions,
  notice,
  tone = 'default',
  children,
  className
}: {
  title: ReactNode
  description?: ReactNode
  /** When supplied, the section starts collapsed and shows this summary. */
  summary?: ReactNode
  actions?: ReactNode
  /** Shown between the heading and the panel, such as a Notice about every row. */
  notice?: ReactNode
  tone?: 'default' | 'danger'
  children: ReactNode
  className?: string
}) => {
  const headingId = useId()
  const panel = (
    <div
      className={cn(
        '@container/settings-panel min-w-0 divide-y divide-surface-border/45 rounded-panel bg-surface-editor',
        tone === 'danger' && 'divide-danger/15 border border-danger/20 bg-danger/5'
      )}
    >
      {children}
    </div>
  )
  if (summary !== undefined) {
    return (
      <section
        aria-labelledby={headingId}
        data-slot='settings-section'
        className={cn('min-w-0', className)}
      >
        <Disclosure>
          <DisclosureSummary className='flex min-h-14 list-none items-center gap-3 rounded-panel bg-surface-editor px-5 py-4 max-sm:px-4 hover:bg-surface-band'>
            <div className='grid min-w-0 flex-1 gap-1'>
              <h2
                id={headingId}
                className='text-sm font-medium'
              >
                {title}
              </h2>
              <span className='text-xs text-foreground-muted [overflow-wrap:anywhere]'>{summary}</span>
            </div>
            <DisclosureChevron
              direction='right'
              className='size-4 text-foreground-muted'
            />
          </DisclosureSummary>
          <div className='pt-2'>{panel}</div>
        </Disclosure>
      </section>
    )
  }
  return (
    <section
      aria-labelledby={headingId}
      data-slot='settings-section'
      className={cn('grid min-w-0 gap-3', className)}
    >
      <div className='flex min-w-0 items-end justify-between gap-4 px-1'>
        <div className='grid min-w-0 gap-1'>
          <h2
            id={headingId}
            className={cn('text-sm font-medium touch:text-base', tone === 'danger' && 'text-danger')}
          >
            {title}
          </h2>
          {description ? (
            <p className='text-xs leading-5 text-foreground-muted touch:text-sm/5'>{description}</p>
          ) : null}
        </div>
        {actions ? <div className='shrink-0'>{actions}</div> : null}
      </div>
      {notice}
      {panel}
    </section>
  )
}

const rowClassName = 'px-5 py-4 max-sm:px-4 touch:py-5'
const stackedRowClassName =
  '@max-[34rem]/settings-panel:flex-col @max-[34rem]/settings-panel:items-stretch @max-[34rem]/settings-panel:gap-3'

/** Rows with a wide control stack until the panel fits both the label and the control side by side. */
const wideStackedRowClassName =
  '@max-[48rem]/settings-panel:flex-col @max-[48rem]/settings-panel:items-stretch @max-[48rem]/settings-panel:gap-3'
const wideContentClassName =
  'w-full max-w-md shrink @min-[64rem]/settings-panel:max-w-xl @max-[48rem]/settings-panel:items-start @max-[48rem]/settings-panel:justify-start'

/**
 * One labelled setting: label and help on the left, the control on the right. Stacks in narrow panels.
 * `wide` is for controls that need room, such as a picker or a text area: those stack in mid-width panels too.
 */
export const SettingsField = ({
  className,
  contentClassName,
  wide = false,
  ...props
}: Omit<ComponentProps<typeof FormField>, 'layout' | 'surface'> & { wide?: boolean }) => (
  <FormField
    {...props}
    layout='horizontal'
    className={cn(rowClassName, stackedRowClassName, wide && wideStackedRowClassName, className)}
    contentClassName={cn(
      '@max-[34rem]/settings-panel:items-start @max-[34rem]/settings-panel:justify-start',
      wide && wideContentClassName,
      contentClassName
    )}
  />
)

/** Free-form content that spans a settings panel row, such as a notice or a group of fields. */
export const SettingsBlock = ({
  children,
  className,
  hidden
}: {
  children: ReactNode
  className?: string
  hidden?: boolean
}) => (
  <div
    hidden={hidden}
    className={cn('min-w-0', rowClassName, className)}
  >
    {children}
  </div>
)

/** A row that is not a form control: a status line, a link out, or an action that runs on its own. */
export const SettingsItem = ({
  title,
  description,
  children,
  className
}: {
  title?: ReactNode
  description?: ReactNode
  children?: ReactNode
  className?: string
}) => (
  <div
    className={cn(
      'flex min-w-0 items-center justify-between gap-4',
      rowClassName,
      stackedRowClassName,
      '@max-[34rem]/settings-panel:items-start',
      className
    )}
  >
    {title || description ? (
      <div className='grid min-w-0 flex-1 gap-1'>
        {title ? <p className='text-sm leading-5 font-medium touch:text-base/6'>{title}</p> : null}
        {description ? (
          <div className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{description}</div>
        ) : null}
      </div>
    ) : null}
    {children ? <div className='flex min-w-0 shrink-0 flex-wrap items-center gap-2'>{children}</div> : null}
  </div>
)
