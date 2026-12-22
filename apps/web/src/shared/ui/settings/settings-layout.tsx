'use client'

import { useId, type ComponentProps, type ReactNode } from 'react'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'

/** Settings pages read as one full-width column of framed sections, each with its heading above its rows. */
export const SettingsSections = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('grid w-full min-w-0 gap-6', className)}>{children}</div>
)

const SectionHeading = ({
  id,
  icon,
  title,
  description,
  tone
}: {
  id: string
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  tone: 'default' | 'danger'
}) => (
  <>
    {icon ? (
      <span
        aria-hidden
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-control [&_svg]:size-4.5',
          tone === 'danger' ? 'bg-danger/12 text-danger' : 'bg-primary/12 text-primary'
        )}
      >
        {icon}
      </span>
    ) : null}
    <div className='grid min-w-0 flex-1 basis-40 gap-0.5'>
      <h2
        id={id}
        className={cn('text-base/6 font-medium', tone === 'danger' && 'text-danger')}
      >
        {title}
      </h2>
      {description ? (
        <div className='text-xs leading-5 text-foreground-muted touch:text-sm/5 [overflow-wrap:anywhere]'>
          {description}
        </div>
      ) : null}
    </div>
  </>
)

const headingClassName = 'flex min-w-0 items-center gap-3 px-4 py-2.5 max-sm:px-3'

/** A frame that carries the heading, around a panel that carries the rows. */
export const SettingsSection = ({
  icon,
  title,
  description,
  summary,
  actions,
  notice,
  tone = 'default',
  children,
  className
}: {
  /** Every section of a page has one. Groups inside something that already shows an icon have none. */
  icon?: ReactNode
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
  const frameClassName = cn('min-w-0 rounded-frame p-1', tone === 'danger' ? 'bg-danger/12' : 'bg-surface-band')
  const panel = (
    <div className='@container/settings-panel min-w-0 divide-y divide-surface-border/45 rounded-panel bg-surface-editor'>
      {children}
    </div>
  )
  if (summary !== undefined) {
    return (
      <section
        aria-labelledby={headingId}
        data-slot='settings-section'
        className={cn(frameClassName, className)}
      >
        <Disclosure>
          <DisclosureSummary className={cn(headingClassName, 'min-h-14 list-none rounded-panel hover:bg-foreground/4')}>
            <SectionHeading
              id={headingId}
              icon={icon}
              title={title}
              description={summary}
              tone={tone}
            />
            <DisclosureChevron
              direction='right'
              className='size-4 text-foreground-muted'
            />
          </DisclosureSummary>
          <div className='pt-1'>{panel}</div>
        </Disclosure>
      </section>
    )
  }
  return (
    <section
      aria-labelledby={headingId}
      data-slot='settings-section'
      className={cn('grid grid-cols-[minmax(0,1fr)]', frameClassName, className)}
    >
      <div className={cn(headingClassName, 'flex-wrap')}>
        <SectionHeading
          id={headingId}
          icon={icon}
          title={title}
          description={description}
          tone={tone}
        />
        {/* The frame is as dark as a secondary button, so buttons on it take the panel's fill instead. */}
        {actions ? <div className='shrink-0 [--surface-band:var(--surface-editor)]'>{actions}</div> : null}
      </div>
      {notice ? <div className='pb-1'>{notice}</div> : null}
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
