import type { ReactNode } from 'react'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'

export const appGalleryColumns =
  '[--grid-columns:1] @min-[30rem]/gallery:[--grid-columns:2] @min-[48rem]/gallery:[--grid-columns:3] @min-[68rem]/gallery:[--grid-columns:4] @min-[88rem]/gallery:[--grid-columns:5]'

export const AppGalleryGrid = ({
  children,
  launcher = false,
  label = inventoryLabels.managed
}: {
  children: ReactNode
  launcher?: boolean
  label?: string
}) => (
  <ul
    aria-label={label}
    className={
      launcher
        ? 'grid grid-cols-2 items-start gap-x-2 gap-y-3 @min-[17rem]/gallery:grid-cols-3 @min-[29rem]/gallery:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]'
        : `grid grid-cols-[repeat(var(--grid-columns),minmax(0,1fr))] gap-3 ${appGalleryColumns}`
    }
  >
    {children}
  </ul>
)
