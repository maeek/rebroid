'use client'

import { localHostId } from '@rebroid/core/contracts/host-values'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { useHostCount, useLocalHostName } from '@/shared/model/hosts/host-colors-context'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostName } from '@/shared/ui/host-name'
import type { ContainerWorkspace, ContainerWorkspaceCatalog } from '@/shared/contracts/container-workspaces'

const homeText = ({ keepsHome, cleanRun }: Pick<ContainerWorkspace, 'cleanRun' | 'keepsHome'>) => {
  if (!keepsHome) return 'homeDeleted'
  return cleanRun ? 'homeClean' : 'homeKept'
}

/** The facts of a workspace: what it is made from, its limits, when it stops by itself and what is kept. */
export const WorkspaceDetails = ({
  workspace,
  catalog,
  owner,
  onChangeIdleLimit
}: {
  workspace: ContainerWorkspace
  /** Null when the orchestrator's images and limits could not be read, and undefined until they are. */
  catalog?: ContainerWorkspaceCatalog | null
  /** Whose it is, for administrators. The name is undefined until it is read. */
  owner?: { name?: string | null }
  /** Left out for an account that may not change when it stops. */
  onChangeIdleLimit?: () => void
}) => {
  const t = useTranslations('containerWorkspaces.page.details')
  const format = useFormatter()
  const formatters = useFormatters()
  const { image, memoryMb, cpus, createdAt, keepsHome, cleanRun, idleLimit, server } = workspace
  const localName = useLocalHostName()
  const hostCount = useHostCount()
  // The catalogue of this release knows only the day of the digest that the next start uses.
  const pinned = catalog?.images.find(({ id, digest }) => id === image.id && digest === image.digest)

  const fields: DetailField[] = [
    { label: t('template'), value: workspace.template?.name ?? t('templateDeleted') },
    // While Rebroid's own server is all there is, it says nothing.
    ...(server.id !== localHostId || hostCount > 1
      ? [
          {
            label: t('server'),
            value: (
              <HostName
                hostId={server.id}
                name={server.name ?? (server.id === localHostId ? (localName ?? t('serverLocal')) : t('serverRemoved'))}
                linked
              />
            )
          }
        ]
      : []),
    { label: t('image'), value: image.name },
    ...(catalog === undefined && image.digest
      ? [{ label: t('imageDate'), value: <Skeleton className='h-4 w-20' /> }]
      : []),
    ...(pinned?.pinnedOn
      ? [
          {
            label: t('imageDate'),
            value: format.dateTime(new Date(pinned.pinnedOn), { dateStyle: 'medium', timeZone: 'UTC' })
          }
        ]
      : []),
    ...(image.updateAvailable ? [{ label: t('imageUpdate'), value: t('imageUpdateValue') }] : []),
    { label: t('memory'), value: formatters.memorySize(memoryMb * 1024 ** 2) },
    { label: t('cpus'), value: t('cpusValue', { cpus }) },
    {
      label: t('idleStop'),
      value: (
        <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          {idleLimit.minutes === null ? t('idleStopNever') : t('idleStopAfter', { minutes: idleLimit.minutes })}
          {onChangeIdleLimit ? (
            <Button
              size='sm'
              variant='secondary'
              aria-label={t('idleStopChange')}
              onClick={onChangeIdleLimit}
            >
              {t('change')}
            </Button>
          ) : null}
        </span>
      )
    },
    ...(owner
      ? [
          {
            label: t('owner'),
            value: owner.name === undefined ? <Skeleton className='h-4 w-24' /> : (owner.name ?? t('ownerNone'))
          }
        ]
      : []),
    { label: t('created'), value: formatters.dateTime(createdAt) },
    // An image of an administrator's own may have none.
    ...(image.digest
      ? [{ label: t('digest'), value: image.digest, copyValue: image.digest, code: true, fullWidth: true }]
      : []),
    { label: t('home'), value: t(homeText({ keepsHome, cleanRun })), fullWidth: true }
  ]
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <DetailFields fields={fields} />
    </Section>
  )
}
