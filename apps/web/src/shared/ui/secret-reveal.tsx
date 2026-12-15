import { cn } from '@/lib/utils'

/** A value shown once, such as a token or signed URL, that the user selects or copies before it is hidden. */
export const SecretReveal = ({ value, className }: { value: string; className?: string }) => (
  <code className={cn('break-all select-all rounded-control bg-surface-band p-3', className)}>{value}</code>
)
