import { trackClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export type MeterTone = 'primary' | 'warning' | 'danger'

const toneClassName: Record<MeterTone, string> = {
  primary: 'bg-primary',
  warning: 'bg-warning',
  danger: 'bg-danger'
}

/**
 * One share of a whole as a thin bar, such as the space a filesystem uses. `value` runs from 0 to 1; `valueText` is
 * what assistive technology reads, such as "6.4 GB of 20 GB".
 */
export const Meter = ({
  value,
  label,
  valueText,
  tone = 'primary',
  className
}: {
  value: number
  label: string
  valueText: string
  tone?: MeterTone
  className?: string
}) => {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div
      role='meter'
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={valueText}
      className={cn('h-1.5 w-full overflow-hidden rounded-full', trackClassName, className)}
    >
      <span
        className={cn('block h-full rounded-full', toneClassName[tone])}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

/** The tone of a share that should stay low: a warning from 85% and danger from 95%. */
export const usageTone = (share: number): MeterTone => {
  if (share >= 0.95) return 'danger'
  if (share >= 0.85) return 'warning'
  return 'primary'
}
