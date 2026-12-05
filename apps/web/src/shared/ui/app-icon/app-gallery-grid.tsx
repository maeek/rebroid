import type { ReactNode } from 'react'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'

export const appGalleryColumns =
  '[--grid-columns:1] @min-[30rem]/gallery:[--grid-columns:2] @min-[48rem]/gallery:[--grid-columns:3] @min-[68rem]/gallery:[--grid-columns:4] @min-[88rem]/gallery:[--grid-columns:5]'

export const AppGalleryGrid = ({
  children,
  label = inventoryLabels.managed
}: {
  children: ReactNode
  label?: string
}) => (
  <ul
    aria-label={label}
    className={`grid grid-cols-[repeat(var(--grid-columns),minmax(0,1fr))] gap-3 ${appGalleryColumns}`}
  >
    {children}
  </ul>
)
