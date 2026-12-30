'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachinePage,
  virtualMachineViewHref,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { headingTileClassName, MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { HostName } from '@/shared/ui/host-name'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import type { HostReadStatus, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

type MachineIdentity = {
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

/** The heading of a machine, from its record and what its host last said. */
export const machineIdentity = (
  machine: VirtualMachineSummary,
  host: HostReadStatus | undefined,
  inFlightShutdown = false
): MachineIdentity => {
  const state = virtualMachineState(machine, { inFlightShutdown, stale: host?.stale ?? false })
  return {
    hostId: machine.hostId,
    uuid: machine.uuid,
    name: virtualMachineName(machine),
    icon: machine.icon ?? machine.osIcon,
    color: machine.color ?? null,
    host: host?.name ?? machine.hostId,
    badge: (
      <>
        <VirtualMachineStateBadge state={state} />
        <MachineRunMark
          machine={virtualMachineRef(machine)}
          linked
        />
      </>
    ),
    textBadge: (
      <span className='flex min-w-0 items-center gap-1.5'>
        <VirtualMachineStateBadge
          state={state}
          variant='text'
          className='text-2xs/3'
        />
        <MachineRunMark
          machine={virtualMachineRef(machine)}
          className='text-2xs/3'
        />
      </span>
    )
  }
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
  const machine = identity ?? screen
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
              linked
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
      sections={views
        .filter(item => item !== 'xml')
        .map(item => ({
          id: item,
          label: t(`views.${item}`),
          href: machine && virtualMachineViewHref(machine.hostId, machine.uuid, item),
          current: view === item || (view === 'xml' && item === 'hardware')
        }))}
      view={view}
      actions={actions}
      viewer={viewer}
      viewerOnDesktop={viewerOnDesktop}
      initialPane={initialPane}
      loading={loading}
      morph={screen ?? identity ?? null}
    >
      {children}
    </MachinePageLayout>
  )
}
