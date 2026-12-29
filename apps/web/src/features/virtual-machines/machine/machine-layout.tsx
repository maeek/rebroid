'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import {
  virtualMachinePage,
  virtualMachineViewHref,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { headingTileClassName, MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { HostName } from '@/shared/ui/host-name'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'

export type MachineIdentity = {
  hostId: string
  uuid: string
  name: string
  icon: string | null
  color: string | null
  /** The state badge in its heading form and in its text form for the phone header. */
  badge: ReactNode
  textBadge: ReactNode
  host: string
  /** Present for an account that may change the name shown in Rebroid. */
  onRename?: (name: string) => Promise<void>
  /** The refresh control in the breadcrumb row. */
  refresh?: ReactNode
}

/** The page of a virtual machine around its console and the open section. */
export const MachineLayout = ({
  identity,
  actions,
  views,
  view,
  viewer,
  viewerOnDesktop,
  children,
  initialPane,
  loading = false,
  screen
}: {
  identity?: MachineIdentity
  actions?: ReactNode
  views: readonly VirtualMachineView[]
  view: VirtualMachineView
  viewer: ReactNode
  /** Off while `viewer` is only a message, which phones show in the console's pane. */
  viewerOnDesktop?: boolean
  children: ReactNode
  initialPane?: 'device' | 'section'
  loading?: boolean
  /** The machine whose page loads, before its identity is known. */
  screen?: { hostId: string; uuid: string }
}) => {
  const t = useTranslations('virtualMachines.machine')
  return (
    <MachinePageLayout
      page={virtualMachinePage(view)}
      identity={
        identity && {
          ...identity,
          nameMaxLength: 64,
          key: `${identity.hostId}/${identity.uuid}`,
          tile: {
            heading: (
              <MachineIconTile
                icon={identity.icon}
                name={identity.name}
                color={identity.color}
                className={headingTileClassName}
                glyphClassName='size-7'
              />
            ),
            compact: (
              <MachineIconTile
                icon={identity.icon}
                name={identity.name}
                color={identity.color}
                compact
              />
            )
          },
          detail: (
            <HostName
              hostId={identity.hostId}
              name={identity.host}
            />
          )
        }
      }
      labels={{
        workspace: t('layout.sections'),
        viewer: t('layout.console'),
        viewerTitle: t('layout.openConsole'),
        screen: t('layout.console'),
        back: t('layout.backTo', { view: t(`views.${view}`) }),
        screenTitle: t('layout.machine')
      }}
      sections={
        identity
          ? views
              .filter(item => item !== 'xml')
              .map(item => ({
                id: item,
                label: t(`views.${item}`),
                href: virtualMachineViewHref(identity.hostId, identity.uuid, item),
                current: view === item || (view === 'xml' && item === 'hardware')
              }))
          : []
      }
      view={view}
      actions={actions}
      viewer={viewer}
      viewerOnDesktop={viewerOnDesktop}
      initialPane={initialPane}
      loadingSections={loading ? 6 : undefined}
      morph={screen ?? identity ?? null}
    >
      {children}
    </MachinePageLayout>
  )
}
