import { useId } from 'react'
import { cn } from '@/lib/utils'
import styles from './rebroid-icon.module.css'

/** The shine over the whole mark, as a gradient to fill it with. */
export const MarkWash = ({ id }: { id: string }) => (
  <defs>
    <linearGradient
      id={id}
      x1='4'
      y1='2'
      x2='11'
      y2='14'
      gradientUnits='userSpaceOnUse'
    >
      <stop stopColor='var(--mark-light)' />
      <stop
        offset='1'
        stopColor='var(--mark-base)'
      />
    </linearGradient>
  </defs>
)

export function RebroidIcon() {
  const wash = useId()
  return (
    <svg
      aria-hidden='true'
      viewBox='0 0 16 16'
      className={cn(styles.icon, 'size-6 shrink-0 text-primary')}
    >
      <MarkWash id={wash} />
      <use
        href='/rebroid-mark.svg#mark'
        fill={`url(#${wash})`}
        stroke={`url(#${wash})`}
        color='var(--mark-cursor)'
      />
    </svg>
  )
}
