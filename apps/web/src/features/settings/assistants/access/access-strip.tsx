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
export const AccessStrip = ({ marks, className }: { marks: readonly AccessMark[]; className?: string }) => (
  <span
    aria-hidden='true'
    className={cn('inline-flex gap-px', className)}
  >
    {marks.map((mark, index) => (
      <span
        key={index}
        data-mark={mark}
        className={cn('h-3 w-1.25 rounded-[1px]', markClassNames[mark])}
      />
    ))}
  </span>
)
