import { IconDeviceMobilePlus, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

const actionClassName = 'h-auto min-h-11 shrink py-1 text-center whitespace-normal max-[380px]:has-[>svg]:px-2'

export function OverviewCreationButtons({ canCreate, canEnroll }: { canCreate: boolean; canEnroll: boolean }) {
  return (
    <>
      {canCreate && (
        <Button
          asChild
          size='sm'
          className={actionClassName}
        >
          <Link href='/devices/new?kind=managed'>
            <IconPlus
              aria-hidden
              className='max-[380px]:hidden'
            />
            New virtual device
          </Link>
        </Button>
      )}
      {canEnroll && (
        <Button
          asChild
          size='sm'
          variant={canCreate ? 'outline' : 'primary'}
          className={actionClassName}
        >
          <Link href='/devices/new?kind=external'>
            <IconDeviceMobilePlus
              aria-hidden
              className='max-[380px]:hidden'
            />
            Connect device
          </Link>
        </Button>
      )}
    </>
  )
}
