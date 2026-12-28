import { ReactNode } from 'react'
import { Visible } from '@/components/ui/visible'
import { cn } from '@/lib/utils'

export const ToolSection = ({
  title,
  description,
  children,
  className,
  hideHeader
}: {
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  className?: string
  hideHeader?: boolean
}) => (
  <section
    className={cn(
      'flex w-full flex-col gap-4 px-5 max-md:px-0',
      {
        'rounded-panel border border-surface-border/70 bg-surface-panel/28 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)] backdrop-blur-md':
          hideHeader
      },
      className
    )}
  >
    <Visible when={!hideHeader}>
      <div className='min-w-0'>
        <h3 className='font-medium'>{title}</h3>
        <Visible when={!!description}>
          <div className='text-xs text-foreground-muted'>{description}</div>
        </Visible>
      </div>
    </Visible>
    {children}
  </section>
)
