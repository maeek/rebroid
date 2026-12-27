import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { machineColors, type MachineColorSource } from './machine-color'

/**
 * The rounded tile behind the glyph of a machine, in the colour of its name or the one chosen for it. Without either
 * it is neutral, for a skeleton or a kind of machine. Decorative: the name sits beside it.
 */
export const MachineTile = ({
  name,
  color,
  icon,
  className,
  children
}: MachineColorSource & {
  /** Names the drawn glyph in the page, for tests. */
  icon?: string
  className?: string
  children: ReactNode
}) => {
  const colors = machineColors({ name, color })
  return (
    <span
      aria-hidden
      data-slot='machine-icon'
      data-machine-icon={icon}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-control',
        !colors && 'bg-surface-band text-foreground-muted',
        className
      )}
      style={colors ? { backgroundColor: colors.background, color: colors.ink } : undefined}
    >
      {children}
    </span>
  )
}
