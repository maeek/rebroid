'use client'

import type { ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { ImageCatalogue } from '../create/image-catalogue'
import { imageGridClassName } from '../create/image-grid'
import { catalogueImage, type TemplateDraft } from './template-draft'
import { TemplateEditor } from './template-editor'
import type { TemplateOptions } from './editor-form'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const newPage = '/admin/workspaces/templates/new'
/** The value of `?image=` for an image that is not in the catalogue. No catalogue image has this id. */
const ownImage = 'own'

const chosenImage = (id: string | null, { catalog }: TemplateOptions): TemplateDraft['image'] | null => {
  if (id === ownImage) return { source: 'own', reference: '' }
  const image = id === null ? null : ({ source: 'catalogue', id } as const)
  return image && catalogueImage(catalog, image) ? image : null
}

/** Step one picks an image, which is then in the address, so that Back returns to the catalogue. */
export const NewTemplatePage = (options: TemplateOptions) => {
  const t = useTranslations('workspaceTemplates')
  const router = useRouter()
  const chosen = useSearchParams().get('image')
  const image = chosenImage(chosen, options)
  const choose = (id: string) => router.push(withQuery(pagePath(newPage), { image: id }))
  return (
    <StandardPage>
      <PageHeader
        page={newPage}
        description={t(image ? 'editor.newDescription' : 'chooseDescription')}
      />
      <PageContent>
        {image ? (
          <TemplateEditor
            key={chosen}
            template={null}
            image={image}
            options={options}
          />
        ) : (
          <ImageCatalogue
            images={options.catalog.images}
            onChoose={({ id }) => choose(id)}
            onChooseOwn={() => choose(ownImage)}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

export const TemplatePage = ({ template, ...options }: TemplateOptions & { template: WorkspaceTemplate }) => {
  const t = useTranslations('workspaceTemplates.editor')
  return (
    <StandardPage>
      <PageHeader
        page='/admin/workspaces/templates/[id]'
        title={template.name}
        description={t('editDescription')}
      />
      <PageContent>
        <TemplateEditor
          key={template.id}
          template={template}
          options={options}
        />
      </PageContent>
    </StandardPage>
  )
}

const LoadingPage = ({ header, children }: { header: ReactNode; children: ReactNode }) => (
  <StandardPage>
    {header}
    <PageContent>
      <div aria-hidden>{children}</div>
    </PageContent>
  </StandardPage>
)

const EditorSkeleton = () => (
  <SettingsSections>
    <Skeleton className='h-72 rounded-panel' />
    <Skeleton className='h-52 rounded-panel' />
    <Skeleton className='h-44 rounded-panel' />
  </SettingsSections>
)

export const NewTemplateLoading = () => {
  const t = useTranslations('workspaceTemplates')
  // A reload keeps the chosen image, and with it the second step.
  if (useSearchParams().has('image'))
    return (
      <LoadingPage
        header={
          <PageHeader
            page={newPage}
            description={t('editor.newDescription')}
          />
        }
      >
        <div className={createPageClassName}>
          <div className={createPageGridClassName}>
            <EditorSkeleton />
          </div>
        </div>
      </LoadingPage>
    )
  return (
    <LoadingPage
      header={
        <PageHeader
          page={newPage}
          description={t('chooseDescription')}
        />
      }
    >
      <div className='grid gap-6'>
        <Skeleton className='h-9 rounded-control sm:max-w-md' />
        <div className={imageGridClassName}>
          {Array.from({ length: 9 }, (_, index) => (
            <Skeleton
              key={index}
              className='h-20 rounded-panel'
            />
          ))}
        </div>
      </div>
    </LoadingPage>
  )
}

export const TemplateLoading = () => {
  const t = useTranslations('workspaceTemplates.editor')
  return (
    <LoadingPage
      header={
        <PageHeader
          page='/admin/workspaces/templates/[id]'
          title={<PageTitleSkeleton />}
          resource={
            <Skeleton
              as='span'
              className='inline-block h-3.5 w-20 align-middle'
            />
          }
          description={t('editDescription')}
        />
      }
    >
      <EditorSkeleton />
    </LoadingPage>
  )
}
