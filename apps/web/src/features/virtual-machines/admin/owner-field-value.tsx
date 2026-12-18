'use client'

import { IconUserPlus } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'

/** An unowned machine's Owner value: the empty state with Adopt beside it for those who may adopt. */
export const UnownedOwnerValue = ({
  unownedLabel,
  adoptLabel,
  onAdopt
}: {
  unownedLabel: string
  adoptLabel: string
  /** Offered to administrators only. */
  onAdopt?: () => void
}) => (
  <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
    <span className='text-foreground-muted'>{unownedLabel}</span>
    {onAdopt ? (
      <Button
        type='button'
        variant='bare'
        className='h-auto gap-1 text-primary underline-offset-4 hover:underline'
        onClick={onAdopt}
      >
        <IconUserPlus className='size-4' />
        {adoptLabel}
      </Button>
    ) : null}
  </span>
)
