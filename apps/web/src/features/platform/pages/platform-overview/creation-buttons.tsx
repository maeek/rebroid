import { IconDeviceMobilePlus, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'

export function OverviewCreationButtons({ canCreate, canEnroll }: { canCreate: boolean; canEnroll: boolean }) {
  return (
    <>
      {canCreate && (
        <Button
          asChild
          size='sm'
          className='min-h-11'
        >
          <Link href='/apps/new'>
            <IconPlus aria-hidden />
            {inventoryLabels.create}
          </Link>
        </Button>
      )}
      {canEnroll && (
        <Button
          asChild
          size='sm'
          variant={canCreate ? 'outline' : 'primary'}
          className='min-h-11'
        >
          <Link href='/devices/new'>
            <IconDeviceMobilePlus aria-hidden />
            {inventoryLabels.enroll}
          </Link>
        </Button>
      )}
    </>
  )
}
