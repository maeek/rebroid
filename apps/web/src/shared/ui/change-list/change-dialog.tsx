'use client'

import type { ReactNode } from 'react'
import { ResponsiveDialog, ResponsiveDialogContent } from '@/components/ui/responsive-dialog'

/** The dialog that lists changes: those about to be saved, and those that wait for the next start of a machine. */
export const ChangeDialog = ({
  open,
  onOpenChange,
  wide = true,
  children
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Leaves room for a text before and after a change, side by side. */
  wide?: boolean
  children: ReactNode
}) => (
  <ResponsiveDialog
    open={open}
    onOpenChange={onOpenChange}
  >
    <ResponsiveDialogContent
      dialogClassName={wide ? 'sm:max-w-5xl' : 'sm:max-w-3xl'}
      drawerClassName='max-h-[90dvh]'
      className='flex max-h-[88dvh] flex-col gap-4 overflow-hidden max-lg:px-5 max-lg:pb-5'
    >
      {/* A drawer puts its content in a box of its own, which has no gap. */}
      <div className='flex min-h-0 flex-col gap-4'>{children}</div>
    </ResponsiveDialogContent>
  </ResponsiveDialog>
)
