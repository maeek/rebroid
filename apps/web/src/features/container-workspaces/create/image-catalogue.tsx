'use client'

import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { SearchField } from '@/shared/ui/search-field'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { useImageDescription } from '../use-image-description'
import { imageGridClassName } from './image-grid'
import { groupImages, type ImageGroupId } from './image-groups'
import { NoMatch } from './no-match'
import type { ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

const ImageCard = ({
  icon,
  name,
  description,
  onChoose
}: {
  icon: ReactNode
  name: string
  description?: string
  onChoose: () => void
}) => {
  const id = useId()
  return (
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
      {icon}
      <span className='grid min-w-0'>
        <strong
          id={`${id}-name`}
          className='truncate font-medium'
        >
          {name}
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
  )
}

/** The apps and desktops of this deployment by category, with a search over them. */
export const ImageCatalogue = ({
  images,
  onChoose,
  onChooseOwn
}: {
  /** Undefined while they are being read. */
  images?: readonly ContainerWorkspaceCatalogImage[]
  onChoose: (image: ContainerWorkspaceCatalogImage) => void
  /** Adds a card for an image that is not in the catalogue. It stays while a search finds nothing. */
  onChooseOwn?: () => void
}) => {
  const t = useTranslations('containerWorkspaces.create')
  const headingId = useId()
  const describe = useImageDescription()
  const descriptionOf = ({ id, description, registry }: ContainerWorkspaceCatalogImage) =>
    registry === null ? describe(id) : description || registry
  const [search, setSearch] = useState('')
  const titleOf = (group: ImageGroupId) => t(`groups.${group}`)
  const groups = groupImages(images ?? [], search, (image, group) =>
    [image.name, titleOf(group), descriptionOf(image), image.registry].join(' ')
  )

  return (
    <div className='grid gap-6'>
      <SearchField
        className='sm:max-w-md'
        value={search}
        placeholder={t('search')}
        onValueChange={setSearch}
      />
      {onChooseOwn ? (
        <div className={imageGridClassName}>
          <ImageCard
            icon={<WorkspaceIconTile imageId='' />}
            name={t('ownImage.title')}
            description={t('ownImage.description')}
            onChoose={onChooseOwn}
          />
        </div>
      ) : null}
      {groups.map(({ id, images: found }) => (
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
            {found.map(image => (
              <li
                key={image.id}
                className='grid min-w-0'
              >
                <ImageCard
                  icon={
                    <WorkspaceIconTile
                      imageId={image.id}
                      name={image.name}
                    />
                  }
                  name={image.name}
                  description={descriptionOf(image)}
                  onChoose={() => onChoose(image)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {images ? null : (
        <div
          aria-hidden
          className={imageGridClassName}
        >
          {Array.from({ length: 9 }, (_, index) => (
            <Skeleton
              key={index}
              className='h-20 rounded-panel'
            />
          ))}
        </div>
      )}
      {images && groups.length === 0 ? <NoMatch text={t('noMatch', { search })} /> : null}
    </div>
  )
}
