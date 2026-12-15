import { useId } from 'react'
import { cn } from '@/lib/utils'
import styles from './rebroid-icon.module.css'

export function RebroidIcon() {
  const wash = useId()
  return (
    <svg
      aria-hidden='true'
      viewBox='0 0 16 16'
      className={cn(styles.icon, 'size-6 shrink-0 text-primary')}
    >
      <defs>
        <linearGradient
          id={wash}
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
      <use
        href='/rebroid-mark.svg#mark'
        fill={`url(#${wash})`}
        stroke={`url(#${wash})`}
        color='var(--mark-cursor)'
      />
    </svg>
  )
}
