import { useContext } from 'react'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import { offersAll } from '@rebroid/core/automation/target-capabilities'
import { cn } from '@/lib/utils'
import { WorkflowMachineTypeContext } from '../../steps/shared/workflow-machine-type'

export type RelativePoint = { x: number; y: number }

/** The drawn screens. The ratio is width to height, and `screen` has to draw exactly that shape. */
const shapes = {
  phone: { ratio: 16 / 25, frame: 'p-2', screen: 'aspect-[16/25] h-32' },
  desktop: { ratio: 16 / 10, frame: 'w-full max-w-56 p-1', screen: 'aspect-[16/10] w-full' }
} as const

/** Where a step acts on the screen of the workflow's type of machine, and where a movement ends. */
export function GesturePreview({
  start,
  end,
  shape
}: {
  start: RelativePoint
  end?: RelativePoint
  /** For steps that only one kind of screen takes. */
  shape?: keyof typeof shapes
}) {
  const type = useContext(WorkflowMachineTypeContext)
  const { ratio, frame, screen } =
    shapes[shape ?? (type && offersAll(machineTypeTargets[type], ['desktop-input']) ? 'desktop' : 'phone')]
  const clamp = ({ x, y }: RelativePoint) => ({ x: Math.max(0, Math.min(x, 1)), y: Math.max(0, Math.min(y, 1)) })
  start = clamp(start)
  if (end) end = clamp(end)
  const angle = end ? (Math.atan2(end.y - start.y, (end.x - start.x) * ratio) * 180) / Math.PI : 0
  const pointStyle = (point: RelativePoint) => ({ left: `${point.x * 100}%`, top: `${point.y * 100}%` })
  return (
    <div
      aria-hidden
      className='flex min-h-40 items-center justify-center rounded-control bg-surface-band/60 p-3'
    >
      <div className={cn('rounded-feature border border-surface-border bg-surface', frame)}>
        <div className={cn('relative rounded-control bg-control/60', screen)}>
          <div className='absolute inset-x-1/4 top-1/2 border-t border-dashed border-surface-border' />
          <div className='absolute inset-y-1/4 left-1/2 border-l border-dashed border-surface-border' />
          {end && (start.x !== end.x || start.y !== end.y) ? (
            <>
              <div
                className='absolute h-0.5 origin-left bg-primary'
                style={{
                  ...pointStyle(start),
                  width: `${Math.hypot(end.x - start.x, (end.y - start.y) / ratio) * 100}%`,
                  transform: `rotate(${angle}deg)`
                }}
              />
              <div
                className='absolute'
                style={{ ...pointStyle(end), transform: `rotate(${angle}deg)` }}
              >
                <div className='absolute -top-1 right-0 border-y-4 border-l-[7px] border-y-transparent border-l-primary' />
              </div>
            </>
          ) : null}
          <div
            className={cn(
              'absolute size-2.5 -translate-1/2 rounded-full border-2 border-primary',
              end ? 'bg-surface' : 'bg-primary ring-4 ring-primary/20'
            )}
            style={pointStyle(start)}
          />
        </div>
      </div>
    </div>
  )
}
