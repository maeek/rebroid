'use client'

import { Handle, Position } from '@xyflow/react'
import { cn } from '@/lib/utils'
import styles from './workflow-canvas.module.css'

const sides = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left]
] as const

const handleTitle = (side: (typeof sides)[number][0], failurePath: boolean) => {
  if (side === 'top') return 'Drag to add a step before this one, or to an earlier step to loop back to it'
  if (side !== 'bottom' && failurePath)
    return 'Drag to add what happens when this step fails, or to an earlier step to loop back to it'
  return 'Drag to add the next step, or to an earlier step to loop back to it'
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
}) => (
  <>
    {sides.map(([id, position]) => (
      <Handle
        key={id}
        id={id}
        type='source'
        position={position}
        isConnectable={connectable}
        title={connectable ? handleTitle(id, failurePath) : undefined}
        className={cn(
          connectable ? styles.handle : styles.hiddenHandle,
          connectable && (occupied.includes(id) ? styles.occupied : styles.free)
        )}
      />
    ))}
  </>
)
