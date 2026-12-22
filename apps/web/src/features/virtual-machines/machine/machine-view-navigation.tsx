'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'
import type { Route } from 'next'

/** The tab switch of a machine's page. */
export const MachineViewNavigation = ({
  views,
  view,
  hrefFor,
  leadingAction
}: {
  views: readonly VirtualMachineView[]
  view: VirtualMachineView
  hrefFor: (view: VirtualMachineView) => Route
  leadingAction?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine')
  return (
    <ResourceNavigation
      label={t('layout.sections')}
      preserveScroll
      leadingAction={leadingAction}
      items={views
        .filter(item => item !== 'xml')
        .map(item => ({
          id: item,
          label: t(`views.${item}`),
          href: hrefFor(item),
          current: view === item || (view === 'xml' && item === 'hardware')
        }))}
    />
  )
}
