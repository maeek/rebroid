'use client'

import { Handle, Position } from '@xyflow/react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import styles from './workflow-canvas.module.css'

const sides = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left]
] as const

const handleTitleKey = (side: (typeof sides)[number][0], failurePath: boolean) => {
  if (side === 'top') return 'before'
  if (side !== 'bottom' && failurePath) return 'failure'
  return 'next'
}

/**
 * A connection point on every side. In loose mode each one can start or end a connection: dragging from one to empty
 * canvas adds a step, and dropping on an earlier step loops back to it.
 */
export const SideHandles = ({
  connectable,
  occupied = [],
  failurePath = false
}: {
  connectable: boolean
  occupied?: string[]
  /** An action's sides start the path it takes when it fails. */
  failurePath?: boolean
}) => {
  const t = useTranslations('automationSteps.handles')
  return (
    <>
      {sides.map(([id, position]) => (
        <Handle
          key={id}
          id={id}
          type='source'
          position={position}
          isConnectable={connectable}
          title={connectable ? t(handleTitleKey(id, failurePath)) : undefined}
          className={cn(
            connectable ? styles.handle : styles.hiddenHandle,
            connectable && (occupied.includes(id) ? styles.occupied : styles.free)
          )}
        />
      ))}
    </>
  )
}
