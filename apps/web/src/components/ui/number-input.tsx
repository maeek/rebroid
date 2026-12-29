'use client'

import { useRef, type ComponentProps } from 'react'
import { IconMinus, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { plainNumberClassName } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { chipInputSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

const limitOf = (limit: number | string | undefined) =>
  limit === undefined || limit === '' ? undefined : Number(limit)

/** For a list or text field in the same column, so every row's control ends on the same edge. */
export const numberInputWidthClassName = 'w-52 max-w-full touch:w-60'

export const NumberInputSkeleton = () => (
  <Skeleton className={cn('touch-control h-9 shrink-0', numberInputWidthClassName)} />
)

const stepButtonClassName =
  'hidden w-9 shrink-0 cursor-pointer place-items-center text-foreground-muted transition-colors duration-150 ease-out hover:bg-surface-band hover:text-foreground disabled:pointer-events-none disabled:opacity-40 touch:w-11 [&_svg]:size-4'

/**
 * An amount, with a button on each side to change it by one step and its unit inside the box. The buttons leave when
 * the box is too narrow for them. The unit hides while the box is empty, where the placeholder speaks for the value.
 * A number that names something, such as a port, is an `Input` instead: nobody steps through those.
 */
export const NumberInput = ({
  unit,
  className,
  buttonStep,
  buttonMin,
  steppers = true,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'ref'> & {
  unit?: string
  /** What one press changes, when it differs from `step`. */
  buttonStep?: number
  /** The lowest value the buttons reach, when smaller ones can only be typed. */
  buttonMin?: number
  /** Off where there is no room to press them, such as a table cell. */
  steppers?: boolean
}) => {
  const t = useTranslations('ui.number')
  const input = useRef<HTMLInputElement>(null)
  const empty = props.value === '' || props.value === undefined
  const unitId = props.id && unit && !empty ? `${props.id}-unit` : undefined
  const min = limitOf(props.min)
  const max = limitOf(props.max)
  const current = empty ? NaN : Number(props.value)
  const locked = props.disabled || props.readOnly
  const change = buttonStep ?? (Number(props.step) || 1)
  const lowest = buttonMin ?? min

  const step = (direction: 1 | -1) => {
    const node = input.current
    if (!node) return
    const typed = node.value === '' ? NaN : Number(node.value)
    if (direction === -1 && lowest !== undefined && typed <= lowest) return
    const base = lowest ?? 0
    const position = (typed - base) / change
    // A value between two steps goes to the next one. The tolerance keeps binary fractions on their step.
    const steps = direction === 1 ? Math.floor(position + 1e-9) + 1 : Math.ceil(position - 1e-9) - 1
    const stepped = Number.isFinite(typed) ? Number((base + steps * change).toPrecision(12)) : base
    const next = String(Math.max(lowest ?? -Infinity, Math.min(max ?? Infinity, stepped)))
    if (next === node.value) return
    // The element's own setter, so React sees a change and calls onChange as if it had been typed.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(node, next)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const stepButton = (direction: 1 | -1) => (
    <button
      type='button'
      // The arrow keys do the same from the field, so the buttons stay out of the tab order.
      tabIndex={-1}
      aria-label={t(direction === 1 ? 'increase' : 'decrease')}
      aria-controls={props.id}
      disabled={
        locked || (direction === 1 ? max !== undefined && current >= max : lowest !== undefined && current <= lowest)
      }
      // The buttons are wider for touch, so they need a wider box to leave room for the number and its unit.
      className={cn(stepButtonClassName, '@min-[9rem]/number:grid touch:@max-[11rem]/number:hidden')}
      // Keep the focus where it is: a tap should not open the keyboard.
      onPointerDown={event => event.preventDefault()}
      onMouseDown={event => event.preventDefault()}
      onClick={() => step(direction)}
    >
      {direction === 1 ? <IconPlus aria-hidden /> : <IconMinus aria-hidden />}
    </button>
  )

  return (
    <div
      data-slot='number-input'
      className={cn('@container/number shrink-0', numberInputWidthClassName, className)}
    >
      <div
        className={cn(
          'flex h-9 items-stretch overflow-clip rounded-control touch:h-(--touch-target-size) has-disabled:has-[input:disabled]:opacity-50 has-[input[aria-invalid=true]]:border-danger',
          chipInputSurfaceClassName
        )}
      >
        {steppers ? stepButton(-1) : null}
        <div className='relative min-w-0 flex-1'>
          <input
            inputMode={Number.isInteger(change) && props.step !== 'any' ? 'numeric' : 'decimal'}
            {...props}
            ref={input}
            type='number'
            onKeyDown={event => {
              props.onKeyDown?.(event)
              const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown'
              if (!arrow || event.defaultPrevented || locked) return
              // The same step as the buttons: the browser counts from the minimum and ignores `buttonStep`.
              event.preventDefault()
              step(event.key === 'ArrowUp' ? 1 : -1)
            }}
            aria-describedby={[props['aria-describedby'], unitId].filter(Boolean).join(' ') || undefined}
            // Room for the unit only while it shows, so an empty box has its whole width for the placeholder.
            style={empty || !unit ? undefined : { paddingInlineEnd: `calc(1rem + ${unit.length}ch)` }}
            className={cn(
              'h-full w-full min-w-0 bg-transparent px-3 text-sm outline-none placeholder:text-foreground-muted disabled:cursor-not-allowed touch:text-base/6',
              plainNumberClassName
            )}
          />
          {unit ? (
            <span
              id={unitId}
              hidden={empty}
              className='pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-foreground-muted touch:text-base/6'
            >
              {unit}
            </span>
          ) : null}
        </div>
        {steppers ? stepButton(1) : null}
      </div>
    </div>
  )
}
