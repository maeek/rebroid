import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import styles from './app-gallery-grid.module.css'

/** A gallery of device tiles: as many phones as fit fill each row, and a landscape screen takes three columns. */
export const AppGalleryGrid = ({
  children,
  label,
  placeholder = false
}: {
  children: ReactNode
  label: string
  /** Shows full rows only, one or on a phone two, whatever number of tiles the width takes. */
  placeholder?: boolean
}) => (
  <div className={styles.root}>
    <ul
      aria-label={label}
      className={cn(styles.list, placeholder && styles.placeholder)}
    >
      {children}
    </ul>
  </div>
)
