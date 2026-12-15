'use client'
import { IconDotsVertical } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { exportDeviceDefinition } from '@/features/applications/definition/export-device-definition'
import { useAppsListContext } from '@/features/applications/list/components/apps-list-context'
import { useFailureText } from '@/hooks/use-failure-text'
import { useOpenAppAsMe } from '@/hooks/use-open-app-as-me'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { EgressRouteKey } from '@/shared/ui/network/egress-route-key'
import {
  deviceAction,
  managementLabels,
  packageMatch,
  statusForDevice,
  titleForDevice,
  type InventoryDevice
} from './inventory-model'

export function InventoryRow({
  device,
  query,
  access,
  canDelete,
  canStop,
  canClone
}: {
  device: InventoryDevice
  query: string
  access: Parameters<typeof deviceAction>[1]
  canDelete: boolean
  canStop: boolean
  canClone: boolean
}) {
  const failureText = useFailureText()
  const actions = useAppsListContext()
  const clone = useOpenAppAsMe()
  const managed = device.kind === 'managed'
  const owned = device.ownerUserId === access.userId
  const primary = deviceAction(device, access)
  const match = packageMatch(device, query)
  const secondary = managed ? device.ownerDisplayName : device.transport.toUpperCase()
  const busy = managed && isAppInProgress(device.status, device.lifecycleStage)
  const selected = actions.selectedIds.has(device.id)
  const details = titleForDevice(device)
  return (
    <li className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:flex-nowrap'>
      {managed && actions.isManaging && (
        <input
          aria-label={`Select ${device.name} (${device.id.slice(-8)})`}
          type='checkbox'
          className='size-4 accent-primary'
          disabled={actions.isBulkWorking}
          checked={selected}
          onChange={() => actions.toggleSelected(device.id)}
        />
      )}
      {managed ? (
        <AppIcon
          appName={device.name}
          icon={device.icon}
          className='size-6 text-3xs'
        />
      ) : (
        <ExternalDeviceArtwork />
      )}
      <div className='min-w-0 flex-1'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <Link
            href={details}
            className='inline-block max-w-full truncate align-bottom font-medium text-foreground hover:underline'
          >
            {device.name}
          </Link>
          {managed && device.egressRoute ? <EgressRouteKey route={device.egressRoute} /> : null}
        </div>
        <div className='text-xs leading-5 text-foreground-muted'>
          {managementLabels[device.kind]}
          {secondary ? ` · ${secondary}` : ''} · <span className='font-mono'>{device.id.slice(-8)}</span>
        </div>
        {match && <p className='break-all text-xs text-foreground-muted'>{match}</p>}
      </div>
      <span className='text-xs text-foreground-muted'>{statusForDevice(device)}</span>
      <div className='flex items-center gap-1'>
        {primary.href ? (
          <Button
            asChild
            size='sm'
            variant='secondary'
          >
            <Link href={primary.href}>{primary.label}</Link>
          </Button>
        ) : (
          managed && (
            <Button
              size='sm'
              variant='secondary'
              disabled={actions.isBulkWorking}
              onClick={() => void actions.startApp(device)}
            >
              Start
            </Button>
          )
        )}
        {managed && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size='icon-sm'
                variant='ghost'
                aria-label={`Actions for ${device.name}`}
              >
                <IconDotsVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem asChild>
                <Link href={appResourceHref(device.id, 'configuration')}>Configuration</Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void exportDeviceDefinition(failureText, device.id)}>
                Export definition
              </DropdownMenuItem>
              {canClone && !owned && (
                <DropdownMenuItem
                  disabled={clone.isCloning}
                  onSelect={() => void clone.openAppAsMe(device.id)}
                >
                  Copy to my devices
                </DropdownMenuItem>
              )}
              {canStop && owned && device.running && (
                <DropdownMenuItem
                  disabled={busy || actions.isBulkWorking}
                  onClick={() => actions.openPendingAppAction({ action: 'stop', app: device })}
                >
                  Stop…
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  disabled={device.status === 'removing' || actions.isBulkWorking}
                  onClick={() => actions.openPendingAppAction({ action: 'delete', app: device })}
                >
                  {device.status === 'provisioning' ? 'Cancel and delete…' : 'Delete…'}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  )
}
