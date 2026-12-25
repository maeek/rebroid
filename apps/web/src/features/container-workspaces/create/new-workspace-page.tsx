'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import {
  containerWorkspaceListQueryKey,
  containerWorkspacesBffPath,
  workspaceTemplatesQueryKey
} from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { SearchField } from '@/shared/ui/search-field'
import { StateView } from '@/shared/ui/state-view'
import { useImageDescription } from '../use-image-description'
import { imageGridClassName } from './image-grid'
import { containsWords, imageGroup } from './image-groups'
import { KeepFilesDialog } from './keep-files-dialog'
import { NewWorkspaceHeader } from './new-workspace-header'
import { NoMatch } from './no-match'
import { TemplateCard } from './template-card'
import { useStartTemplate } from './use-start-template'
import type {
  ContainerWorkspaces,
  WorkspaceTemplate,
  WorkspaceTemplates
} from '@/shared/contracts/container-workspaces'

type Props = {
  templates: WorkspaceTemplates
  /** Null while the containers could not be read. The cards then offer only a start. */
  workspaces: ContainerWorkspaces | null
  /** Whether the deployment can show the screen of a container, or null while that could not be read. */
  relayInstalled: boolean | null
  userId: string
  administrator: boolean
}

/** What this deployment lacks for containers, told before one is started. */
const DeploymentNotices = ({
  templates,
  relayInstalled
}: Pick<Props, 'relayInstalled'> & { templates: readonly WorkspaceTemplate[] }) => {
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
  workspaces,
  relayInstalled,
  userId
}: Omit<Props, 'templates' | 'administrator'> & { templates: readonly WorkspaceTemplate[] }) => {
  const t = useTranslations('containerWorkspaces')
  const failureText = useFailureText()
  const descriptionOf = useImageDescription()
  const [search, setSearch] = useState('')
  /** The template whose start waits for an answer about the files. */
  const [asked, setAsked] = useState<WorkspaceTemplate | null>(null)
  const [refused, setRefused] = useState<unknown>(null)
  const { data } = useQuery({
    queryKey: containerWorkspaceListQueryKey,
    queryFn: ({ signal }) => getBff<ContainerWorkspaces>(containerWorkspacesBffPath, signal),
    initialData: workspaces ?? undefined,
    ...useLiveQueryOptions(['container-workspaces'], 5_000)
  })
  const { start, startingId } = useStartTemplate((template, error) => {
    if (template.home === 'user-choice') setRefused(error)
    else failureText.toast(t('actions.startFailed', { name: template.name }), error)
  })

  const own = data?.workspaces.filter(({ ownerUserId }) => ownerUserId === userId) ?? []
  const describe = ({ description, image }: WorkspaceTemplate) => description || descriptionOf(image.id ?? '')
  const found = templates.filter(template =>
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
        templates={templates}
        relayInstalled={relayInstalled}
      />
      <SearchField
        className='sm:max-w-md'
        value={search}
        placeholder={t('create.search')}
        onValueChange={setSearch}
      />
      {found.length > 0 ? (
        <ul className={imageGridClassName}>
          {found.map(template => (
            <TemplateCard
              key={template.id}
              template={template}
              description={describe(template)}
              own={own.filter(workspace => workspace.template?.id === template.id)}
              starting={startingId === template.id}
              disabled={startingId !== null && startingId !== template.id}
              onStart={() => {
                if (template.home !== 'user-choice') {
                  void start(template)
                  return
                }
                setRefused(null)
                setAsked(template)
              }}
            />
          ))}
        </ul>
      ) : (
        <NoMatch text={t('create.noMatch', { search })} />
      )}
      <KeepFilesDialog
        template={asked}
        pending={startingId !== null}
        failure={refused}
        onClose={() => setAsked(null)}
        onStart={(template, keepHome) => {
          setRefused(null)
          void start(template, keepHome)
        }}
      />
    </div>
  )
}

/** The apps and desktops an account may use. A click starts one, as an administrator set it up. */
export const NewWorkspacePage = ({ templates: initial, administrator, ...gallery }: Props) => {
  const t = useTranslations('containerWorkspaces.create')
  const {
    data: { templates }
  } = useQuery({
    queryKey: workspaceTemplatesQueryKey,
    queryFn: ({ signal }) => getBff<WorkspaceTemplates>(`${containerWorkspacesBffPath}/templates`, signal),
    initialData: initial,
    ...useLiveQueryOptions(['container-workspaces'], 30_000)
  })
  return (
    <StandardPage>
      <NewWorkspaceHeader />
      <PageContent>
        {templates.length > 0 ? (
          <Gallery
            {...gallery}
            templates={templates}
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
                      href: pagePath('/admin/workspaces/new'),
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
