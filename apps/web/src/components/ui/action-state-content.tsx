import type { ReactNode } from 'react'
import styles from './action-motion.module.css'

export const ActionStateContent = ({
  state,
  states,
  reserveWidth = false
}: {
  state: string
  states: ReadonlyArray<{ key: string; content: ReactNode }>
  reserveWidth?: boolean
}) => (
  <span
    data-slot='action-state-content'
    className={styles.swap}
  >
    {states.map(item => (
      <span
        key={item.key}
        className={styles.layer}
        data-active={item.key === state}
        data-sizes-control={reserveWidth || item.key === state || undefined}
        aria-hidden={item.key !== state || undefined}
        inert={item.key !== state || undefined}
      >
        {item.content}
      </span>
    ))}
  </span>
)
