import type { BadgeTone } from '@/components/ui/badge'

/** The tone of a machine's state. `muted` is a state that may no longer be true, such as one from a stale host. */
export type MachineStateTone = BadgeTone | 'muted'
