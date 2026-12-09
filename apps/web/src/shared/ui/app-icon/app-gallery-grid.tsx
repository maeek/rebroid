import type { ReactNode } from 'react'
import styles from './app-gallery-grid.module.css'

/** A gallery of device tiles: phones stand side by side and landscape screens take two columns on the same baseline. */
export const AppGalleryGrid = ({ children, label }: { children: ReactNode; label: string }) => (
  <div className={styles.root}>
    <ul
      aria-label={label}
      className={styles.list}
    >
      {children}
    </ul>
  </div>
)
