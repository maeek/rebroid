'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { useFormatters } from '@/lib/use-formatters'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import type {
  ContainerWorkspace,
  ContainerWorkspaceCatalog,
  WorkspaceTemplate
} from '@/shared/contracts/container-workspaces'

/** The facts of a workspace: what it is made from, its limits, when it stops by itself and what is kept. */
export const WorkspaceDetails = ({
  workspace,
  catalog,
  template,
  owner
}: {
  workspace: ContainerWorkspace
  /** Null while the orchestrator's images and limits could not be read. */
  catalog: ContainerWorkspaceCatalog | null
  /** What it is made from, where the account may still use it. */
  template: WorkspaceTemplate | undefined
  /** Whose it is, for administrators. */
  owner?: { name: string | null }
}) => {
  const t = useTranslations('containerWorkspaces.page.details')
  const format = useFormatter()
  const formatters = useFormatters()
  const { image, memoryMb, cpus, createdAt, keepsHome } = workspace
  // The catalog knows only the day of the digest that the next start uses.
  const pinned = catalog?.images.find(({ id, digest }) => id === image.id && digest === image.digest)

  const fields: DetailField[] = [
    { label: t('template'), value: workspace.template?.name ?? t('templateDeleted') },
    { label: t('image'), value: image.name },
    ...(pinned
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
    ...(template
      ? [
          {
            label: t('idleStop'),
            value:
              template.idleMinutes === null ? t('idleStopNever') : t('idleStopAfter', { minutes: template.idleMinutes })
          }
        ]
      : []),
    ...(owner ? [{ label: t('owner'), value: owner.name ?? t('ownerNone') }] : []),
    { label: t('created'), value: formatters.dateTime(createdAt) },
    // An image of an administrator's own may have none.
    ...(image.digest
      ? [{ label: t('digest'), value: image.digest, copyValue: image.digest, code: true, fullWidth: true }]
      : []),
    { label: t('home'), value: t(keepsHome ? 'homeKept' : 'homeDeleted'), fullWidth: true }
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
