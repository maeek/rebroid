'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { useFormatters } from '@/lib/use-formatters'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { useImageText } from '../use-image-text'
import type { ContainerWorkspace, ContainerWorkspaceCatalog } from '@/shared/contracts/container-workspaces'

/** The facts of a workspace: its image, its limits, when it stops by itself and what is kept. */
export const WorkspaceDetails = ({
  workspace,
  catalog,
  owner
}: {
  workspace: ContainerWorkspace
  /** Null while the orchestrator's images and limits could not be read. */
  catalog: ContainerWorkspaceCatalog | null
  /** Whose it is, for administrators. */
  owner?: { name: string | null }
}) => {
  const t = useTranslations('containerWorkspaces.page.details')
  const format = useFormatter()
  const formatters = useFormatters()
  const imageText = useImageText()
  const { image, memoryMb, cpus, createdAt } = workspace
  // The catalog knows only the day of the digest that the next start uses.
  const offered = catalog?.images.find(({ digest }) => digest === image.digest)
  const idleMinutes = catalog?.idleMinutes ?? null

  const fields: DetailField[] = [
    { label: t('image'), value: `${imageText(image).title} · ${image.name}` },
    ...(offered
      ? [
          {
            label: t('imageDate'),
            value: format.dateTime(new Date(offered.pinnedOn), { dateStyle: 'medium', timeZone: 'UTC' })
          }
        ]
      : []),
    ...(image.updateAvailable ? [{ label: t('imageUpdate'), value: t('imageUpdateValue') }] : []),
    { label: t('memory'), value: formatters.memorySize(memoryMb * 1024 ** 2) },
    { label: t('cpus'), value: t('cpusValue', { cpus }) },
    ...(catalog
      ? [
          {
            label: t('idleStop'),
            value: idleMinutes === null ? t('idleStopNever') : t('idleStopAfter', { minutes: idleMinutes })
          }
        ]
      : []),
    ...(owner ? [{ label: t('owner'), value: owner.name ?? t('ownerNone') }] : []),
    { label: t('created'), value: formatters.dateTime(createdAt) },
    { label: t('digest'), value: image.digest, copyValue: image.digest, code: true, fullWidth: true },
    { label: t('home'), value: t('homeValue'), fullWidth: true }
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
