'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ResponsiveDialogDescription, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'

export type ChangeView = 'settings' | 'xml'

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
