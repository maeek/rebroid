'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'

export type ChangeView = 'settings' | 'xml'

/** The dialog that lists hardware changes: those about to be saved, and those that wait for the next start. */
export const ChangeDialog = ({
  open,
  onOpenChange,
  wide = true,
  children
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Leaves room for the XML before and after a change, side by side. */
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

/** The top of the dialog, with the switch between the changed settings and their XML when there is XML to show. */
export const ChangeDialogHead = ({
  title,
  description,
  hasXml,
  view,
  onViewChange,
  children
}: {
  title: string
  description: string
  hasXml: boolean
  view: ChangeView
  onViewChange: (view: ChangeView) => void
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.devices.review')
  return (
    <div className='grid shrink-0 gap-2 px-1 lg:pe-9'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
        {hasXml ? (
          <SegmentedControl<ChangeView>
            size='sm'
            aria-label={t('view')}
            value={view}
            onValueChange={onViewChange}
            options={[
              { value: 'settings', label: t('settings') },
              { value: 'xml', label: 'XML' }
            ]}
          />
        ) : null}
      </div>
      <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
      {children}
    </div>
  )
}
