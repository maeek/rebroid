'use client'

import { useContext, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { StateTransition } from '@/components/ui/state-transition'
import { cn } from '@/lib/utils'
import { getAppStatusKey, getAppStatusLabel, getAppStatusTone } from '@/shared/model/applications/app-status-label'
import { displayNameLength } from '@/shared/model/input-limits'
import { deviceRef } from '@/shared/model/workflows/machine-refs'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { AppIconSkeleton } from '@/shared/ui/device-page/app-icon-skeleton'
import { MobileDeviceActionSlot } from '@/shared/ui/device-page/mobile-device-action-slot'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

export const AppViewerHeading = ({
  app,
  externalDevice,
  children,
  className,
  onRename,
  showStatusBadge = false,
  loading: reading = false
}: {
  externalDevice?: { id?: string; name: string; status: string; ready: boolean }
  app?: Pick<AppDefinition, 'id' | 'name' | 'icon' | 'status' | 'lifecycleStage'>
  /** Lets a click on the name change it. */
  onRename?: (name: string) => Promise<void>
  children?: ReactNode
  className?: string
  showStatusBadge?: boolean
  /** Holds a place for the device while nothing is known of it. */
  loading?: boolean
}) => {
  const t = useTranslations('sharedUi.editableTitle')
  const mobileActions = useContext(MobileDeviceActionSlot)
  if (mobileActions) return children ? createPortal(children, mobileActions) : null
  const statusLabel = app ? getAppStatusLabel(app.status, app.lifecycleStage) : undefined
  const name = externalDevice?.name ?? app?.name
  const loading = reading && name === undefined
  return (
    <PageHeadingRow
      actions={children}
      className={cn('device-heading w-full shrink-0', className)}
      titleClassName='flex-[1_1_5rem]'
    >
      <div className='flex min-h-12 w-full min-w-0 items-start gap-2.5 sm:min-h-12.5 sm:gap-4'>
        {loading ? <AppIconSkeleton className='size-12 shrink-0' /> : null}
        {externalDevice && !loading && <ExternalDeviceArtwork className='size-12' />}
        {app && !loading ? (
          <AppIcon
            appName={app.name}
            icon={app.icon}
            className='size-12 shrink-0'
          />
        ) : null}
        <div className='flex min-w-0 flex-1 flex-col items-start gap-1'>
          <h1
            className='max-w-full truncate text-xl/6 font-medium'
            title={loading ? undefined : name}
          >
            {loading ? (
              <Skeleton
                as='span'
                className='block h-6 w-36 max-w-full'
              />
            ) : (
              <EditableTitle
                title={name || '<App Name>'}
                label={t('name')}
                maxLength={displayNameLength.max}
                onRename={onRename}
              />
            )}
          </h1>
          {loading && showStatusBadge ? <Skeleton className='h-5.5 w-16 max-sm:h-4 max-sm:w-14' /> : null}
          {loading ? null : (
            <div className='flex max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1'>
              {externalDevice && (
                <Badge variant={externalDevice.ready ? 'success' : 'neutral'}>{externalDevice.status}</Badge>
              )}
              {showStatusBadge && app ? (
                <Badge
                  variant={getAppStatusTone(app.status, getAppStatusKey(app.status, app.lifecycleStage))}
                  className={cn(
                    'max-w-full whitespace-normal max-sm:px-2 max-sm:py-0 max-sm:text-2xs/3.5',
                    app.status === 'error' &&
                      'border-danger/40 bg-danger/22 text-foreground shadow-none hover:bg-danger/22'
                  )}
                >
                  <StateTransition
                    identity={app.id}
                    state={statusLabel ?? app.status}
                  >
                    {statusLabel}
                  </StateTransition>
                </Badge>
              ) : null}
              <MachineRunMark
                machine={deviceRef(externalDevice, app)}
                linked
              />
            </div>
          )}
        </div>
      </div>
    </PageHeadingRow>
  )
}
