'use client'

import type { ReactNode } from 'react'
import { ContextMenuSheetProvider } from '@/components/ui/context-menu'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'

/** A row's actions on touch: the same menu items as its context menu, as a bottom sheet. */
export function DataGridRowSheet({
  title,
  open,
  onOpenChange,
  children
}: {
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <Drawer
      open={open}
      onOpenChange={next => onOpenChange(next)}
    >
      <DrawerContent>
        <DrawerTitle className='truncate px-5 pb-2 text-base'>{title}</DrawerTitle>
        <ContextMenuSheetProvider value={{ close: () => onOpenChange(false) }}>
          <div
            data-slot='data-grid-row-sheet'
            className='grid gap-0.5 overflow-y-auto px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
          >
            {children}
          </div>
        </ContextMenuSheetProvider>
      </DrawerContent>
    </Drawer>
  )
}
