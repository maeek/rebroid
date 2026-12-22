import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { pagePath } from '@/shared/navigation/path'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { sessionOwnerId } from './casting-sidecar-utils'
import type { CastingApplication } from './casting-sidecar-utils'
import type { DisplaySidecarSession } from '@/shared/contracts/diagnostics'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export const createCastingSessionColumns = ({
  appsById,
  ownerNames,
  t
}: {
  appsById: Map<string, CastingApplication>
  ownerNames: Map<string, string>
  t: ReturnType<typeof useTranslations<'settingsCasting.sessions'>>
}): DataGridColumnDef<DisplaySidecarSession>[] => [
  {
    id: 'application',
    accessorFn: session => session.applicationId ?? '',
    header: t('columns.deviceAndUser'),
    size: 352,
    enableHiding: false,
    meta: { compactSlot: 'title', label: t('columns.deviceAndUser'), skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <CastingSessionIdentity
        session={row.original}
        appsById={appsById}
        ownerNames={ownerNames}
      />
    )
  },
  {
    id: 'id',
    accessorFn: session => session.id,
    header: t('columns.sessionId'),
    size: 224,
    meta: { label: t('columns.sessionId') },
    cell: ({ row }) => <span className='truncate text-sm text-foreground-muted'>{row.original.id}</span>
  },
  {
    id: 'status',
    accessorFn: session => session.status,
    header: t('columns.status'),
    size: 112,
    meta: { compactSlot: 'status', label: t('columns.status'), skeleton: { kind: 'badge' } },
    cell: ({ row }) => <CastingSessionStatusBadge status={row.original.status} />
  },
  {
    id: 'lastActivityAt',
    accessorFn: session => session.lastActivityAt,
    header: t('columns.lastActivity'),
    size: 192,
    meta: { compactSlot: 'details', label: t('columns.lastActivity'), showCompactLabel: true },
    cell: ({ row }) => <CastingSessionTime value={row.original.lastActivityAt} />
  },
  {
    id: 'expiresAt',
    accessorFn: session => session.expiresAt,
    header: t('columns.expires'),
    size: 192,
    meta: { compactSlot: 'details', label: t('columns.expires'), showCompactLabel: true },
    cell: ({ row }) => <CastingSessionTime value={row.original.expiresAt} />
  }
]

const CastingSessionIdentity = ({
  session,
  appsById,
  ownerNames,
  className
}: {
  session: DisplaySidecarSession
  appsById: Map<string, CastingApplication>
  ownerNames: Map<string, string>
  className?: string
}) => {
  const t = useTranslations('settingsCasting.sessions')
  const app = session.applicationId ? appsById.get(session.applicationId) : undefined
  const ownerId = sessionOwnerId(session, app)

  return (
    <div className={`${className ?? 'flex min-w-0 flex-col gap-1'} ${styles.settingsStack}`}>
      {session.applicationId ? (
        <ResourceLink
          className='block truncate font-medium'
          href={
            session.provider === 'external'
              ? externalDeviceHref(session.applicationId, 'connection')
              : appResourceHref(session.applicationId, 'configuration')
          }
        >
          {session.deviceName ?? app?.name ?? session.applicationId}
        </ResourceLink>
      ) : (
        <span>{t('unassignedDevice')}</span>
      )}
      {ownerId ? (
        <ResourceLink
          className='block truncate text-xs'
          href={pagePath('/admin/security/users/[id]', { id: ownerId })}
        >
          {ownerNames.get(ownerId) ?? ownerId}
        </ResourceLink>
      ) : (
        <span className='text-xs text-foreground-muted'>{t('unknownUser')}</span>
      )}
    </div>
  )
}

const CastingSessionTime = ({ value }: { value: string }) => {
  const format = useFormatters()
  return <span className='text-sm text-foreground-muted'>{format.dateTime(value)}</span>
}

const CastingSessionStatusBadge = ({ status }: { status: DisplaySidecarSession['status'] }) => {
  const t = useTranslations('settingsCasting.sessions')
  return (
    <DataGridStatus
      tone={status === 'active' ? 'success' : 'neutral'}
      pulse={status === 'active'}
    >
      {t('statusValue', { status })}
    </DataGridStatus>
  )
}
