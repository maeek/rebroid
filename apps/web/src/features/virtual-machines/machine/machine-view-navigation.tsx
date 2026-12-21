'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

/** The tab switch of a machine's pages, on the machine page and on its administration page. */
export const MachineViewNavigation = ({
  views,
  view,
  hrefFor,
  leadingAction,
  showConsole = false
}: {
  views: readonly VirtualMachineView[]
  view: VirtualMachineView
  hrefFor: (view: VirtualMachineView) => string
  leadingAction?: ReactNode
  showConsole?: boolean
}) => {
  const t = useTranslations('virtualMachines.machine')
  return (
    <ResourceNavigation
      label={t('layout.sections')}
      preserveScroll
      leadingAction={leadingAction}
      items={views
        .filter(item => item !== 'xml' && (showConsole || item !== 'console'))
        .map(item => ({
          id: item,
          label: t(`views.${item}`),
          href: hrefFor(item),
          current: view === item || (view === 'xml' && item === 'devices')
        }))}
    />
  )
}
