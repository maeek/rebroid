'use client'
import { IconDotsVertical } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useExportDeviceDefinition } from '@/features/applications/definition/export-device-definition'
import { useAppsListContext } from '@/features/applications/list/components/apps-list-context'
import { useOpenAppAsMe } from '@/hooks/use-open-app-as-me'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { EgressRouteKey } from '@/shared/ui/network/egress-route-key'
import { managedDeviceAction, managedDeviceModel } from './managed-device-model'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

export function ManagedDeviceRow({
  device,
  match,
  access,
  canDelete,
  canStop,
  canClone
}: {
  device: AppGalleryItem
  match: string | null
  access: Parameters<typeof managedDeviceAction>[1]
  canDelete: boolean
  canStop: boolean
  canClone: boolean
}) {
  const t = useTranslations('machines')
  const statusLabel = useAppStatusLabel()
  const exportDefinition = useExportDeviceDefinition()
  const actions = useAppsListContext()
  const clone = useOpenAppAsMe()
  const owned = device.ownerUserId === access.userId
  const primary = managedDeviceAction(device, access)
  const busy = isAppInProgress(device.status, device.lifecycleStage)
  return (
    <InventoryRow
      device={device}
      href={managedDeviceModel.href(device)}
      match={match}
      facts={[t('source.managed'), device.ownerDisplayName].filter(Boolean).join(' · ')}
      status={statusLabel(device.status, device.lifecycleStage)}
      badge={device.egressRoute ? <EgressRouteKey route={device.egressRoute} /> : null}
      leading={
        <>
          {actions.isManaging && (
            <input
              aria-label={t('row.select', { name: device.name, id: device.id.slice(-8) })}
              type='checkbox'
              className='size-4 accent-primary'
              disabled={actions.isBulkWorking}
              checked={actions.selectedIds.has(device.id)}
              onChange={() => actions.toggleSelected(device.id)}
            />
          )}
          <AppIcon
            appName={device.name}
            icon={device.icon}
            className='size-6 text-3xs'
          />
        </>
      }
    >
      {primary.href ? (
        <Button
          asChild
          size='sm'
          variant='secondary'
        >
          <Link href={primary.href}>{t(`action.${primary.action}`)}</Link>
        </Button>
      ) : (
        <Button
          size='sm'
          variant='secondary'
          disabled={actions.isBulkWorking}
          onClick={() => void actions.startApp(device)}
        >
          {t('action.start')}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size='icon-sm'
            variant='ghost'
            aria-label={t('row.actionsFor', { name: device.name })}
          >
            <IconDotsVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem asChild>
            <Link href={appResourceHref(device.id, 'configuration')}>{t('row.configuration')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportDefinition(device.id)}>
            {t('row.exportDefinition')}
          </DropdownMenuItem>
          {canClone && !owned && (
            <DropdownMenuItem
              disabled={clone.isCloning}
              onSelect={() => void clone.openAppAsMe(device.id)}
            >
              {t('row.copyToMine')}
            </DropdownMenuItem>
          )}
          {canStop && owned && device.running && (
            <DropdownMenuItem
              disabled={busy || actions.isBulkWorking}
              onClick={() => actions.openPendingAppAction({ action: 'stop', app: device })}
            >
              {t('row.stop')}
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem
              disabled={device.status === 'removing' || actions.isBulkWorking}
              onClick={() => actions.openPendingAppAction({ action: 'delete', app: device })}
            >
              {device.status === 'provisioning' ? t('row.cancelAndDelete') : t('row.delete')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </InventoryRow>
  )
}
