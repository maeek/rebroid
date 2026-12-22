import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { StatusDot } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'

const badgeVariants = cva('inline-flex items-center rounded-control border px-2.5 py-0.5 text-xs font-medium', {
  variants: {
    variant: {
      neutral: 'border-surface-border/60 bg-surface-band/65 text-foreground',
      info: 'border-info/30 bg-info/12 text-info',
      danger: 'border-danger/30 bg-danger/12 text-danger',
      warning: 'border-warning/30 bg-warning/12 text-warning',
      outline: 'text-foreground',
      success: 'border-success/30 bg-success/12 text-success'
    }
  },
  defaultVariants: {
    variant: 'neutral'
  }
})

/** The status tones a badge, status dot or grid status can carry. */
export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  /** Shown before the label, such as a status icon. */
  icon?: React.ReactNode
}

const statusVariants = new Set<BadgeProps['variant']>(['info', 'success', 'warning', 'danger'])

/** A short label. In a status tone it leads with a dot, unless it has an icon of its own. */
function Badge({ className, variant, icon, children, ...props }: BadgeProps) {
  const dot = !icon && typeof children === 'string' && statusVariants.has(variant)
  return (
    <span
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    >
      {icon}
      {dot ? (
        <StatusDot
          size='sm'
          className='mr-1.5 bg-current'
        />
      ) : null}
      {children}
    </span>
  )
}

export { Badge }
