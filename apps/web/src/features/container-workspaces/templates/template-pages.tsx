'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { useStreamed } from '@/hooks/use-streamed'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { SettingsBlock, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { ImageCatalogue } from '../create/image-catalogue'
import { catalogueImage, type TemplateDraft } from './template-draft'
import { TemplateEditor } from './template-editor'
import type { TemplateOptionReads, TemplateOptions } from './editor-form'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const newPage = '/admin/workspaces/templates/new'
const savedPage = '/admin/workspaces/templates/[id]'
/** The value of `?image=` for an image that is not in the catalogue. No catalogue image has this id. */
const ownImage = 'own'

const chosenImage = (
  id: string | null,
  { catalog }: Pick<TemplateOptions, 'catalog'>
): TemplateDraft['image'] | null => {
  if (id === ownImage) return { source: 'own', reference: '' }
  const image = id === null ? null : ({ source: 'catalogue', id } as const)
  return image && catalogueImage(catalog, image) ? image : null
}

/** The editor may be in use before the gateways and the servers are known. */
const useTemplateOptions = ({
  options: source,
  gateways: gatewaysSource,
  servers: serversSource
}: Partial<TemplateOptionReads>) => {
  const { data: read } = useStreamed(source)
  const { data: gateways } = useStreamed(gatewaysSource)
  const { data: servers } = useStreamed(serversSource)
  return {
    options: read?.ok ? { ...read.data, gateways, servers } : undefined,
    failure: read && !read.ok ? read.failure : undefined
  }
}

const useBackToTemplates = () => {
  const t = useTranslations('workspaceTemplates')
  return { label: t('back'), href: pagePath('/admin/workspaces/templates') }
}

/** The sections of the editor, with placeholders for their fields only. */
const EditorSkeleton = () => {
  const t = useTranslations('workspaceTemplates.editor')
  const tNetwork = useTranslations('workspaceTemplates.editor.networkAccess')
  const sections = [
    { id: 'details', title: t('details'), fields: 3 },
    { id: 'size', title: t('size'), fields: 2 },
    { id: 'home', title: t('home'), fields: 1 },
    { id: 'access', title: t('access'), fields: 2 },
    { id: 'network', title: tNetwork('title'), fields: 1 }
  ]
  return (
    <SettingsSections>
      {sections.map(({ id, title, fields }) => (
        <SettingsSection
          key={id}
          title={title}
        >
          {Array.from({ length: fields }, (_, index) => (
            <SettingsBlock
              key={index}
              className='flex items-center justify-between gap-6'
            >
              <Skeleton className='h-4 w-28' />
              <Skeleton className='h-9 w-full max-w-md touch:h-11' />
            </SettingsBlock>
          ))}
        </SettingsSection>
      ))}
    </SettingsSections>
  )
}

/**
 * Step one picks an image, which is then in the address, so that Back returns to the catalogue. Without the options the
 * page is loading.
 */
export const NewTemplatePage = (reads: Partial<TemplateOptionReads>) => {
  const t = useTranslations('workspaceTemplates')
  const router = useRouter()
  const backAction = useBackToTemplates()
  const chosen = useSearchParams().get('image')
  const { options, failure } = useTemplateOptions(reads)
  if (failure)
    return (
      <PlatformRouteUnavailable
        page={newPage}
        description={t('chooseDescription')}
        failure={failure}
        backAction={backAction}
      />
    )
  const image = options && chosenImage(chosen, options)
  // Until the catalogue is there, the address says which step it is.
  const editing = options ? Boolean(image) : chosen !== null
  const choose = (id: string) => router.push(withQuery(pagePath(newPage), { image: id }))
  return (
    <StandardPage>
      <PageHeader
        page={newPage}
        description={t(editing ? 'editor.newDescription' : 'chooseDescription')}
      />
      <PageContent>
        {options && image ? (
          <TemplateEditor
            key={chosen}
            template={null}
            image={image}
            options={options}
          />
        ) : null}
        {editing && !options ? (
          <div className={createPageClassName}>
            <div className={createPageGridClassName}>
              <EditorSkeleton />
            </div>
          </div>
        ) : null}
        {editing ? null : (
          <ImageCatalogue
            images={options?.catalog.images}
            onChoose={({ id }) => choose(id)}
            onChooseOwn={() => choose(ownImage)}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

export const TemplatePage = ({
  template,
  ...reads
}: Partial<TemplateOptionReads> & { template: WorkspaceTemplate }) => {
  const t = useTranslations('workspaceTemplates.editor')
  const backAction = useBackToTemplates()
  const { options, failure } = useTemplateOptions(reads)
  if (failure)
    return (
      <PlatformRouteUnavailable
        page={savedPage}
        title={template.name}
        description={t('editDescription')}
        failure={failure}
        backAction={backAction}
      />
    )
  return (
    <StandardPage>
      <PageHeader
        page={savedPage}
        title={template.name}
        description={t('editDescription')}
      />
      <PageContent>
        {options ? (
          <TemplateEditor
            key={template.id}
            template={template}
            options={options}
          />
        ) : (
          <EditorSkeleton />
        )}
      </PageContent>
    </StandardPage>
  )
}

export const NewTemplateLoading = () => <NewTemplatePage />

export const TemplateLoading = () => {
  const t = useTranslations('workspaceTemplates.editor')
  return (
    <StandardPage>
      <PageHeader
        page={savedPage}
        title={<PageTitleSkeleton />}
        resource={
          <Skeleton
            as='span'
            className='inline-block h-3.5 w-20 align-middle'
          />
        }
        description={t('editDescription')}
      />
      <PageContent>
        <EditorSkeleton />
      </PageContent>
    </StandardPage>
  )
}
