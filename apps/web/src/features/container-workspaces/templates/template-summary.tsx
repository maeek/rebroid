'use client'

import { useTranslations } from 'next-intl'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { catalogueImage, imageIdText, type TemplateDraft } from './template-draft'
import type { DraftSummary } from './use-draft-summary'
import type { ContainerWorkspaceCatalog } from '@/shared/contracts/container-workspaces'

/** The new template in a few lines, as the editor currently describes it. */
export const TemplateSummary = ({
  draft,
  catalog,
  summary
}: {
  draft: TemplateDraft
  catalog: ContainerWorkspaceCatalog
  summary: DraftSummary
}) => {
  const t = useTranslations('workspaceTemplates.editor')
  const { image } = draft
  const imageName =
    image.source === 'own' ? t('ownImage') : (catalogueImage(catalog, image)?.name ?? imageIdText(image.id))
  const rows: [label: string, value: string][] = [
    [t('size'), summary.size],
    ...(summary.servers ? [[t('servers.title'), summary.servers] satisfies [string, string]] : []),
    [t('home'), summary.home],
    [t('access'), summary.access],
    [t('network'), summary.network]
  ]
  return (
    <div className='grid gap-4'>
      <div className='flex min-w-0 items-center gap-3'>
        <WorkspaceIconTile
          imageId={image.source === 'own' ? '' : image.id}
          name={draft.name.trim() || imageName}
          color={draft.color}
        />
        <div className='grid min-w-0'>
          <strong className='truncate text-base font-medium'>{draft.name.trim() || imageName}</strong>
          <span className='truncate text-xs text-foreground-muted touch:text-sm/5'>{imageName}</span>
        </div>
      </div>
      <dl className='grid gap-2 text-sm touch:text-base/6'>
        {rows.map(([label, value]) => (
          <div
            key={label}
            className='grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3'
          >
            <dt className='text-foreground-muted'>{label}</dt>
            <dd className='min-w-0 [overflow-wrap:anywhere]'>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
