'use client'

import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/** Settings pages read as one full-width column of panels, each with its heading above its rows. */
export const SettingsSections = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('grid w-full min-w-0 gap-5', className)}>{children}</div>
)

const SectionHeading = ({
  id,
  title,
  description,
  tone
}: {
  id: string
  title: ReactNode
  description?: ReactNode
  tone: 'default' | 'danger'
}) => (
  <div className='grid min-w-0 flex-1 basis-48 gap-1'>
    <h2
      id={id}
      className={cn('font-medium touch:text-lg/6', tone === 'danger' && 'text-danger')}
    >
      {title}
    </h2>
    {description ? <div className='text-sm text-foreground-muted [overflow-wrap:anywhere]'>{description}</div> : null}
  </div>
)

/** One panel: the heading, then rows divided by hairlines. It has the same inset and heading as a panel `Section`. */
export const SettingsSection = ({
  title,
  description,
  summary,
  revealed = false,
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
  /** Keeps a collapsed section open, such as while a field in it has to be corrected. */
  revealed?: boolean
  actions?: ReactNode
  /** Shown between the heading and the rows, such as a Notice about every row. */
  notice?: ReactNode
  tone?: 'default' | 'danger'
  children: ReactNode
  className?: string
}) => {
  const headingId = useId()
  const disclosure = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (revealed && disclosure.current) disclosure.current.open = true
  })
  const rows = <div className='@container/settings-panel min-w-0 divide-y divide-surface-border/45'>{children}</div>
  if (summary !== undefined) {
    return (
      <section
        aria-labelledby={headingId}
        data-slot='settings-section'
        className={cn(panelSurfaceClassName, 'min-w-0', className)}
      >
        <Disclosure ref={disclosure}>
          <DisclosureSummary className='flex min-w-0 list-none items-center gap-3 rounded-panel px-6 py-5 max-sm:px-4 max-sm:py-4'>
            <SectionHeading
              id={headingId}
              title={title}
              description={summary}
              tone={tone}
            />
            <DisclosureChevron
              direction='right'
              className='size-4 text-foreground-muted'
            />
          </DisclosureSummary>
          {rows}
        </Disclosure>
      </section>
    )
  }
  return (
    <section
      aria-labelledby={headingId}
      data-slot='settings-section'
      className={cn(panelSurfaceClassName, 'grid min-w-0 grid-cols-[minmax(0,1fr)]', className)}
    >
      <div className='flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-3 px-6 pt-6 max-sm:px-4 max-sm:pt-4'>
        <SectionHeading
          id={headingId}
          title={title}
          description={description}
          tone={tone}
        />
        {actions ? <div className='shrink-0'>{actions}</div> : null}
      </div>
      {notice ? <div className='px-6 pt-4 max-sm:px-4'>{notice}</div> : null}
      {rows}
    </section>
  )
}

const rowClassName = 'px-6 py-4 max-sm:px-4 touch:py-5'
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
