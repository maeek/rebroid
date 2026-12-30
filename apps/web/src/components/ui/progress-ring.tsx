'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

type RingTone = 'primary' | 'success' | 'warning' | 'danger'
export type ProgressRingTone = Exclude<RingTone, 'danger'>

const strokeClassName: Record<RingTone, string> = {
  primary: 'stroke-primary',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger'
}

const percentOf = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100)

/**
 * The ring alone, for a share such as the used space of a disk. Decorative: say what it is in words beside it.
 * `value` runs from 0 to 1; null spins.
 */
export const Ring = ({
  value,
  tone = 'primary',
  size = 56,
  className
}: {
  value: number | null
  tone?: RingTone
  size?: number
  className?: string
}) => {
  const stroke = Math.max(3, Math.round(size / 12))
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const percent = value === null ? null : percentOf(value)
  const offset = percent === null ? circumference * 0.72 : circumference * (1 - percent / 100)
  return (
    <span
      aria-hidden
      className={cn('relative inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className={cn('-rotate-90', percent === null && 'motion-safe:animate-spin')}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill='none'
          strokeWidth={stroke}
          className='stroke-surface-band'
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill='none'
          strokeWidth={stroke}
          strokeLinecap='round'
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={cn(
            'transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none',
            strokeClassName[tone]
          )}
        />
      </svg>
      {percent === null ? null : (
        <span className={cn('absolute font-medium tabular-nums', size < 48 ? 'text-2xs' : 'text-xs')}>{percent}%</span>
      )}
    </span>
  )
}

/**
 * How far a long task is, as a ring with the percentage inside, after Magic UI's circular progress. `value` runs
 * from 0 to 1; null spins until the task knows its length.
 */
export const ProgressRing = ({
  value,
  label,
  valueText,
  tone = 'primary',
  size = 56,
  className
}: {
  value: number | null
  label: string
  /** What assistive technology reads, such as "2.1 GB of 8 GB". */
  valueText?: string
  tone?: ProgressRingTone
  size?: number
  className?: string
}) => {
  const t = useTranslations('ui')
  const percent = value === null ? null : percentOf(value)
  return (
    <div
      role='progressbar'
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-valuetext={valueText ?? (percent === null ? t('progress.inProgress') : undefined)}
      className={cn('inline-grid shrink-0', className)}
    >
      <Ring
        value={value}
        tone={tone}
        size={size}
      />
    </div>
  )
}
