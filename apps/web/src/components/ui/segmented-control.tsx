'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { filledFocusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export type SegmentedControlOption<Value extends string> = {
  value: Value
  label: ReactNode
  disabled?: boolean
}

/** Where the chosen option lies in the group, in fractions of a pixel, also while a dialog around it scales in. */
const measureSelected = (group: HTMLElement) => {
  const selected = group.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
  if (!selected?.offsetWidth) return null
  const outer = group.getBoundingClientRect()
  const inner = selected.getBoundingClientRect()
  const scale = outer.width / Number.parseFloat(getComputedStyle(group).width)
  if (!(scale > 0)) return null
  const pixels = (length: number) => `${Number((length / scale).toFixed(2))}px`
  return {
    translate: `${pixels(inner.left - outer.left)} ${pixels(inner.top - outer.top)}`,
    width: pixels(inner.width),
    height: pixels(inner.height)
  }
}

/** An option that starts a row has the edge of the control beside it, and no hairline. */
const markRowStarts = (group: HTMLElement) => {
  for (const option of group.querySelectorAll<HTMLElement>('[role="radio"]')) {
    option.toggleAttribute('data-row-start', option.offsetLeft === 0)
  }
}

const placeHighlight = (group: HTMLElement, highlight: HTMLElement, animate: boolean) => {
  markRowStarts(group)
  const place = measureSelected(group)
  // Nothing is selected, or the control is not laid out yet. The option then draws its own fill.
  if (!place) {
    delete group.dataset.highlight
    return
  }
  const ready = group.dataset.highlight === 'ready'
  const target = `${place.translate} ${place.width} ${place.height}`
  // Already there or on its way, so a slide in progress goes on.
  if (ready && highlight.dataset.target === target) return
  highlight.dataset.target = target
  const still = !animate || !ready
  if (still) highlight.style.transition = 'none'
  Object.assign(highlight.style, place)
  if (!still) return
  // Settle at the new place before motion is allowed again.
  void highlight.offsetWidth
  highlight.style.transition = ''
  group.dataset.highlight = 'ready'
}

/** Slides one highlight between the options, also across rows when they wrap. */
const useSlidingHighlight = () => {
  const groupRef = useRef<HTMLDivElement>(null)
  const highlightRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (groupRef.current && highlightRef.current) placeHighlight(groupRef.current, highlightRef.current, true)
  })

  useLayoutEffect(() => {
    const group = groupRef.current
    const highlight = highlightRef.current
    if (!group || !highlight || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => placeHighlight(group, highlight, false))
    observer.observe(group)
    return () => observer.disconnect()
  }, [])

  return { groupRef, highlightRef }
}

/** Single choice for a few short, mutually exclusive options: one box of joined cells, shaped like a field. */
export const SegmentedControl = <Value extends string>({
  value,
  options,
  onValueChange,
  disabled = false,
  size = 'md',
  look = 'field',
  className,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy
}: {
  value: Value
  options: readonly SegmentedControlOption<Value>[]
  onValueChange: (value: Value) => void
  disabled?: boolean
  /** `sm` matches the height of small buttons, for toolbars. */
  size?: 'md' | 'sm'
  /** `view` is for a floating toolbar, where the options say which view is open: a neutral pill without the accent. */
  look?: 'field' | 'view'
  className?: string
  id?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}) => {
  const { groupRef, highlightRef } = useSlidingHighlight()
  const isView = look === 'view'
  return (
    <RadioGroup
      ref={groupRef}
      id={id}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      value={value}
      disabled={disabled}
      onValueChange={(next: Value) => onValueChange(next)}
      className={cn(
        // The edge is a ring, so the highlight lies over it. High contrast drops rings and shows the outline instead.
        'group/segments relative isolate inline-flex max-w-full flex-wrap outline-1 -outline-offset-1 outline-transparent data-[disabled]:opacity-50',
        isView
          ? 'rounded-full bg-surface-band p-1'
          : 'rounded-control bg-control inset-ring inset-ring-control-border/70',
        className
      )}
    >
      <span
        ref={highlightRef}
        aria-hidden='true'
        className={cn(
          'pointer-events-none invisible absolute top-0 left-0 -z-10 transition-[translate,width,height] duration-200 ease-out-strong motion-reduce:transition-none group-data-[highlight=ready]/segments:visible',
          // A light tint in a softer accent edge, which at 70% still reaches 3:1 with every accent.
          // The fill is opaque, which keeps the grey edge from showing through the accent edge.
          isView
            ? 'rounded-full bg-foreground/12'
            : 'rounded-control bg-control-chosen inset-ring-2 inset-ring-primary/70'
        )}
      />
      {options.map((option, index) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          data-divided={
            !isView && index > 0 && option.value !== value && options[index - 1]?.value !== value ? '' : undefined
          }
          className={cn(
            'relative inline-flex cursor-pointer items-center justify-center font-medium whitespace-nowrap text-foreground-muted transition-[color] duration-150 ease-out hover:text-foreground data-[checked]:text-foreground forced-colors:data-[checked]:underline data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
            // A hairline between two options, which gives way to the edge of the chosen one.
            'before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-control-border before:opacity-0 before:transition-opacity before:duration-150 data-[divided]:before:opacity-100 data-[row-start]:before:hidden',
            isView ? 'rounded-full' : 'rounded-control',
            size === 'sm' ? 'min-h-8 px-3 text-xs touch:min-h-10.5' : 'min-h-9 px-4 text-sm touch:min-h-11',
            // Two or three short options get cells of the same width.
            options.length <= 3 && (size === 'sm' ? 'min-w-12' : 'min-w-20'),
            // The look of the highlight, until the highlight itself has its place.
            isView
              ? 'group-not-data-[highlight=ready]/segments:data-[checked]:bg-foreground/12'
              : 'group-not-data-[highlight=ready]/segments:data-[checked]:bg-control-chosen group-not-data-[highlight=ready]/segments:data-[checked]:inset-ring-2 group-not-data-[highlight=ready]/segments:data-[checked]:inset-ring-primary/70',
            filledFocusRingClassName
          )}
        >
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

/** Loading stand-in that takes the exact size the control will have, including when its options wrap. */
export const SegmentedControlPlaceholder = ({
  options,
  className
}: {
  options: readonly SegmentedControlOption<string>[]
  className?: string
}) => (
  <div
    aria-hidden='true'
    inert
    className={cn('relative inline-flex max-w-full', className)}
  >
    <SegmentedControl
      value=''
      options={options}
      onValueChange={() => {}}
      className={cn('invisible', className)}
    />
    <Skeleton className='absolute inset-0 rounded-control' />
  </div>
)
