import type { ComponentProps } from 'react'
import { IconArrowLeft } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'

/** Returns from a run's details to the device's run history. */
export const RunHistoryBackButton = (
  props: Omit<ComponentProps<typeof Button>, 'children' | 'variant' | 'size' | 'className'>
) => (
  <Button
    variant='ghost'
    size='sm'
    className='justify-self-start'
    {...props}
  >
    <IconArrowLeft />
    Run history
  </Button>
)
