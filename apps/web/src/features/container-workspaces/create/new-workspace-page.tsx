'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { SearchField } from '@/shared/ui/search-field'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { useImageDescription } from '../use-image-description'
import { WorkspaceIconTile } from '../workspace-icon'
import { groupImages, type ImageGroupId } from './image-groups'
import { NewWorkspaceDialog } from './new-workspace-dialog'
import { NewWorkspaceHeader } from './new-workspace-header'
import type { ContainerWorkspaceCatalog, ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

export const imageGridClassName = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'

/** What this deployment lacks for containers, told before one is made. */
const DeploymentNotices = ({ catalog }: { catalog: ContainerWorkspaceCatalog }) => {
  const t = useTranslations('containerWorkspaces.create')
  return (
    <>
      {catalog.firewallMissing ? (
        <Notice
          tone='warning'
          title={t('firewallMissing.title')}
          description={t('firewallMissing.description')}
        />
      ) : null}
      {catalog.relayInstalled ? null : (
        <Notice
          tone='warning'
          title={t('relayMissing.title')}
          description={t('relayMissing.description')}
        />
      )}
    </>
  )
}

const ImageCard = ({
  image,
  description,
  onChoose
}: {
  image: ContainerWorkspaceCatalogImage
  description?: string
  onChoose: () => void
}) => {
  const id = useId()
  return (
    <li className='grid min-w-0'>
      <button
        type='button'
        aria-labelledby={`${id}-name`}
        aria-describedby={description ? `${id}-description` : undefined}
        onClick={onChoose}
        className={cn(
          panelSurfaceClassName,
          focusRingClassName,
          'flex min-w-0 cursor-pointer items-center gap-3 p-4 text-start',
          // The hover of the other choosers of a new machine.
          'hover:border-control-border-strong/50 hover:bg-surface-band motion-safe:transition-colors'
        )}
      >
        <WorkspaceIconTile imageId={image.id} />
        <span className='grid min-w-0'>
          <strong
            id={`${id}-name`}
            className='truncate font-medium'
          >
            {image.name}
          </strong>
          {description ? (
            <span
              id={`${id}-description`}
              className='line-clamp-2 text-sm text-foreground-muted'
            >
              {description}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

const Gallery = ({ catalog }: { catalog: ContainerWorkspaceCatalog }) => {
  const t = useTranslations('containerWorkspaces')
  const headingId = useId()
  const descriptionOf = useImageDescription()
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<ContainerWorkspaceCatalogImage | null>(null)
  const titleOf = (group: ImageGroupId) => t(`create.groups.${group}`)
  const groups = groupImages(catalog.images, search, (image, group) =>
    [image.name, titleOf(group), descriptionOf(image.id)].join(' ')
  )

  return (
    <div className='grid gap-6'>
      <DeploymentNotices catalog={catalog} />
      <SearchField
        className='sm:max-w-md'
        value={search}
        placeholder={t('create.search')}
        onValueChange={setSearch}
      />
      {groups.map(({ id, images }) => (
        <section
          key={id}
          aria-labelledby={`${headingId}-${id}`}
          className='grid gap-3'
        >
          <h2
            id={`${headingId}-${id}`}
            className='text-base font-medium'
          >
            {titleOf(id)}
          </h2>
          <ul className={imageGridClassName}>
            {images.map(image => (
              <ImageCard
                key={image.id}
                image={image}
                description={descriptionOf(image.id)}
                onChoose={() => setChosen(image)}
              />
            ))}
          </ul>
        </section>
      ))}
      {groups.length === 0 ? (
        <div className='grid justify-items-center gap-3 py-12 text-center'>
          <StateIllustration
            kind='inventory'
            size='page'
          />
          <p
            role='status'
            className='text-sm text-foreground-muted'
          >
            {t('create.noMatch', { search })}
          </p>
        </div>
      ) : null}
      <NewWorkspaceDialog
        catalog={catalog}
        image={chosen}
        onClose={() => setChosen(null)}
      />
    </div>
  )
}

/** Creating a container workspace: an app or desktop from the catalogue, then its name and size in a dialog. */
export const NewWorkspacePage = ({ catalog }: { catalog: ContainerWorkspaceCatalog }) => {
  const t = useTranslations('containerWorkspaces.create')
  return (
    <StandardPage>
      <NewWorkspaceHeader />
      <PageContent>
        {catalog.images.length > 0 ? (
          <Gallery catalog={catalog} />
        ) : (
          <Notice
            tone='warning'
            title={t('noImages')}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

export const NewWorkspacePageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('containerWorkspaces')
  return (
    <StandardPage>
      <NewWorkspaceHeader />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('create.loadFailed.title')}
          description={t('create.loadFailed.description')}
          backAction={{ label: t('page.backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
