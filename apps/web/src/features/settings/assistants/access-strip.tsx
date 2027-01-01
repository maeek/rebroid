import { cn } from '@/lib/utils'

/** `held` is allowed, but something else is in the way, such as the scopes of a token. */
export type AccessMark = 'works' | 'held' | 'off'

const markClassNames: Record<AccessMark, string> = {
  works: 'bg-primary',
  // Hollow, so that it differs from the other two without its color.
  held: 'inset-ring-[1.5px] inset-ring-primary',
  off: 'bg-control-edge/30'
}

/**
 * One mark for each action of an area, to see at a glance how much is open. The words beside it say the same, so screen
 * readers skip it.
 */
export const AccessStrip = ({
  marks,
  small = false,
  className
}: {
  marks: readonly AccessMark[]
  /** For a picture of all the areas together. */
  small?: boolean
  className?: string
}) => (
  <span
    aria-hidden='true'
    className={cn('inline-flex gap-px', className)}
  >
    {marks.map((mark, index) => (
      <span
        key={index}
        data-mark={mark}
        className={cn('rounded-[1px]', small ? 'h-2.5 w-1' : 'h-3 w-1.25', markClassNames[mark])}
      />
    ))}
  </span>
)
