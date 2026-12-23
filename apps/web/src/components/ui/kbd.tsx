import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** What a key looks like, also where it is a button. The thicker lower edge makes it a cap. */
export const keyCapClassName =
  'inline-flex items-center justify-center rounded-[0.4rem] border border-b-2 border-control-border bg-control font-sans leading-none font-medium text-foreground'

/** The name of one key. */
export const Kbd = ({ className, ...props }: ComponentProps<'kbd'>) => (
  <kbd
    className={cn(keyCapClassName, 'h-5.5 min-w-5.5 px-1.5 text-2xs whitespace-nowrap', className)}
    {...props}
  />
)

/** Keys pressed together. */
export const KbdGroup = ({ keys, className }: { keys: readonly string[]; className?: string }) => (
  <span className={cn('inline-flex items-center gap-1', className)}>
    {keys.map(key => (
      <Kbd key={key}>{key}</Kbd>
    ))}
  </span>
)
