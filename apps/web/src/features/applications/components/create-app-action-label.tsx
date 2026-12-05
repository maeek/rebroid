import { cn } from '@/lib/utils'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { compactPageActionClassName } from '@/shared/ui/page/page-header'

export const createAppActionClassName = cn(compactPageActionClassName, 'max-sm:w-[7.5rem] max-sm:px-3')

export const CreateAppActionLabel = () => (
  <span>
    <span
      aria-hidden
      className='sm:hidden'
    >
      Create
    </span>
    <span className='max-sm:sr-only'>{inventoryLabels.create}</span>
  </span>
)
