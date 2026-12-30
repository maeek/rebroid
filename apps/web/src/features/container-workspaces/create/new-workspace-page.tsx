'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { useStreamed } from '@/hooks/use-streamed'
import { useStreamedQuery } from '@/hooks/use-streamed-query'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { containerWorkspaceListQueryKey, containerWorkspacesBffPath } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { SearchField } from '@/shared/ui/search-field'
import { StateView } from '@/shared/ui/state-view'
import { useWorkspaceTemplates, type WorkspaceTemplatesRead } from '../templates/use-workspace-templates'
import { useImageDescription } from '../use-image-description'
import { imageGridClassName } from './image-grid'
import { containsWords, imageGroup } from './image-groups'
import { NewWorkspaceHeader } from './new-workspace-header'
import { NoMatch } from './no-match'
import { TemplateCard } from './template-card'
import { useStartTemplate } from './use-start-template'
import type { ContainerWorkspaces, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'
import type { PageRead, Streamed } from '@/shared/model/streamed'

type Reads = {
  /** Without it the page is loading, with the templates this browser saw last. */
  templates: WorkspaceTemplatesRead
  /** A container of the account changes its card, so nothing starts before this answers. A failure lets it start. */
  workspaces: Streamed<PageRead<ContainerWorkspaces>>
  /** Whether the deployment can show the screen of a container, or null when that could not be read. */
  relayInstalled: Streamed<boolean | null>
  userId: string
}
type Props = Reads & { administrator: boolean }

/** What this deployment lacks for containers, told before one is started. */
const DeploymentNotices = ({
  templates,
  relayInstalled
}: {
  relayInstalled?: boolean | null
  templates: readonly WorkspaceTemplate[]
}) => {
  const t = useTranslations('containerWorkspaces.create')
  const held = templates.filter(({ needsFirewall }) => needsFirewall).length
  return (
    <>
      {held > 0 ? (
        <Notice
          tone='warning'
          title={t(held === templates.length ? 'firewallMissing.title' : 'firewallMissing.titleSome')}
          description={t('firewallMissing.description')}
        />
      ) : null}
      {relayInstalled === false ? (
        <Notice
          tone='warning'
          title={t('relayMissing.title')}
          description={t('relayMissing.description')}
        />
      ) : null}
    </>
  )
}

const Gallery = ({
  templates,
  outdated,
  workspaces,
  relayInstalled: relaySource,
  userId
}: Partial<Omit<Reads, 'templates'>> & {
  /** Undefined while they are being read. */
  templates?: readonly WorkspaceTemplate[]
  outdated: boolean
}) => {
  const t = useTranslations('containerWorkspaces')
  const failureText = useFailureText()
  const descriptionOf = useImageDescription()
  const [search, setSearch] = useState('')
  const { data: relayInstalled } = useStreamed(relaySource)
  const { data, outdated: ownOutdated } = useStreamedQuery(workspaces, {
    queryKey: containerWorkspaceListQueryKey,
    queryFn: ({ signal }) => getBff<ContainerWorkspaces>(containerWorkspacesBffPath, signal),
    // The other pages with this list go on with it, and so does this one.
    keepOnFailure: true,
    ...useLiveQueryOptions(['container-workspaces'], 5_000)
  })
  const waiting = outdated || ownOutdated
  const { start, startingId } = useStartTemplate((template, error) => {
    failureText.toast(t('actions.startFailed', { name: template.name }), error)
  })

  const own = data?.workspaces.filter(({ ownerUserId }) => ownerUserId === userId) ?? []
  const describe = ({ description, image }: WorkspaceTemplate) => description || descriptionOf(image.id ?? '')
  const found = templates?.filter(template =>
    containsWords(
      [
        template.name,
        template.description,
        template.image.name,
        descriptionOf(template.image.id ?? ''),
        t(`create.groups.${imageGroup(template.image.category)}`)
      ].join(' '),
      search
    )
  )

  return (
    <div className='grid gap-6'>
      <DeploymentNotices
        templates={outdated ? [] : (templates ?? [])}
        relayInstalled={relayInstalled}
      />
      <SearchField
        className='sm:max-w-md'
        value={search}
        placeholder={t('create.search')}
        onValueChange={setSearch}
      />
      {found ? null : (
        <div
          aria-hidden
          className={imageGridClassName}
        >
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton
              key={index}
              className='h-32 rounded-panel'
            />
          ))}
        </div>
      )}
      {found?.length ? (
        <ul className={imageGridClassName}>
          {found.map(template => (
            <TemplateCard
              key={template.id}
              template={template}
              description={describe(template)}
              own={own.filter(workspace => workspace.template?.id === template.id)}
              starting={startingId === template.id}
              disabled={waiting || (startingId !== null && startingId !== template.id)}
              onStart={keepHome => void start(template, keepHome)}
            />
          ))}
        </ul>
      ) : null}
      {found?.length === 0 ? <NoMatch text={t('create.noMatch', { search })} /> : null}
    </div>
  )
}

/** The apps and desktops an account may use. A click starts one, as an administrator set it up. */
export const NewWorkspacePage = ({ templates: source, administrator = false, ...reads }: Partial<Props>) => {
  const t = useTranslations('containerWorkspaces.create')
  const { templates, outdated, failure } = useWorkspaceTemplates(source)
  if (failure) return <NewWorkspacePageFailure requestId={failure.requestId} />
  return (
    <StandardPage>
      <NewWorkspaceHeader />
      <PageContent>
        {templates?.length !== 0 || outdated ? (
          <Gallery
            {...reads}
            templates={templates?.length === 0 ? undefined : templates}
            outdated={outdated}
          />
        ) : (
          <StateView
            kind='empty'
            scope='grid'
            headingLevel={2}
            title={t('empty.title')}
            description={t(administrator ? 'empty.administrator' : 'empty.description')}
            actions={
              administrator
                ? [
                    {
                      label: t('empty.add'),
                      href: pagePath('/admin/workspaces/templates/new'),
                      variant: 'primary',
                      icon: <IconPlus aria-hidden />
                    }
                  ]
                : undefined
            }
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

const NewWorkspacePageFailure = ({ requestId }: { requestId?: string }) => {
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

export const NewWorkspaceLoading = () => <NewWorkspacePage />
