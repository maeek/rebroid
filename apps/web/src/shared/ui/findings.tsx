import type { ReactNode } from 'react'
import { IconAlertTriangle, IconCircleCheck, IconInfoCircle } from '@tabler/icons-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { cn } from '@/lib/utils'

export type FindingTone = Exclude<BadgeTone, 'neutral'>

type Finding = {
  id: string
  tone: FindingTone
  title: string
  description: ReactNode
  /** In place of the icon of the tone. */
  Icon?: typeof IconInfoCircle
}

const findingIcons: Record<FindingTone, typeof IconInfoCircle> = {
  danger: IconAlertTriangle,
  warning: IconAlertTriangle,
  info: IconInfoCircle,
  success: IconCircleCheck
}

const findingClassName: Record<FindingTone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  info: 'text-info',
  success: 'text-success'
}

/** What needs attention on a resource, or that nothing does, in words. */
export const Findings = ({ findings }: { findings: readonly Finding[] }) => (
  <ul className='grid gap-3'>
    {findings.map(({ id, tone, title, description, Icon = findingIcons[tone] }) => (
      <li
        key={id}
        className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5'
      >
        <Icon
          aria-hidden
          className={cn('mt-0.5 size-5', findingClassName[tone])}
        />
        <p className='font-medium'>{title}</p>
        <p className='col-start-2 text-sm text-foreground-muted'>{description}</p>
      </li>
    ))}
  </ul>
)

type Message = {
  id: string
  label: string
  tone: BadgeTone
  /** What a program wrote, shown as it is. */
  text: ReactNode
  /** Beside the label, such as the time. */
  detail?: ReactNode
  /** Makes the text fold away; the value says whether it starts open. */
  open?: boolean
}

const messageClassName = 'rounded-control bg-surface-band/60'
const messageTextClassName = 'font-mono text-xs break-words whitespace-pre-wrap'

/** Messages of a program, such as the hypervisor's warnings or the output of a health check. */
export const Messages = ({ messages }: { messages: readonly Message[] }) => (
  <ul className='grid gap-2'>
    {messages.map(({ id, label, tone, text, detail, open }) => {
      const badge = (
        <Badge
          variant={tone}
          className='w-fit'
        >
          {label}
        </Badge>
      )
      if (open === undefined)
        return (
          <li
            key={id}
            className={cn(messageClassName, 'grid gap-1 px-3 py-2')}
          >
            {detail ? (
              <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
                {badge}
                <span className='text-xs text-foreground-muted tabular-nums'>{detail}</span>
              </div>
            ) : (
              badge
            )}
            <p className={messageTextClassName}>{text}</p>
          </li>
        )
      return (
        <li key={id}>
          <Disclosure
            open={open}
            className={messageClassName}
          >
            <DisclosureSummary className='touch-control flex items-center justify-between gap-3 rounded-control px-3 py-2'>
              <span className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1'>
                {badge}
                <span className='text-xs text-foreground-muted tabular-nums'>{detail}</span>
              </span>
              <DisclosureChevron />
            </DisclosureSummary>
            <p className={cn(messageTextClassName, 'max-h-80 overflow-y-auto px-3 pb-2')}>{text}</p>
          </Disclosure>
        </li>
      )
    })}
  </ul>
)
