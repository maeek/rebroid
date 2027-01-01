'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { useFailureText } from '@/hooks/use-failure-text'
import { containerWorkspaceCondition, containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import {
  ChoiceIcon,
  choiceGlyphClassName,
  choiceRows,
  ChoicesLoading,
  ChoicesNote,
  choiceTileClassName,
  firstChoices,
  MachineChoice,
  MoreChoices
} from '@/shared/ui/machine-choice-card'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { useWorkspaceTemplates, type WorkspaceTemplatesRead } from '../templates/use-workspace-templates'
import { templateStart } from './template-start'
import { useOwnWorkspaces, type OwnWorkspacesRead } from './use-own-workspaces'
import { useStartTemplate } from './use-start-template'
import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const allHref = pagePath('/machines/new/container')

type Choice = { template: WorkspaceTemplate } & ReturnType<typeof templateStart>

/** What the account has open comes first, then what it can start. */
const rank = ({ template, existing, mayStart }: Choice) => {
  if (existing) return existing.state === 'running' ? 0 : 1
  return mayStart && template.enabled ? 2 : 3
}

const choicesOf = (templates: readonly WorkspaceTemplate[], own: readonly ContainerWorkspace[]): Choice[] =>
  templates
    .map(template => ({
      template,
      ...templateStart(
        template,
        own.filter(workspace => workspace.template?.id === template.id)
      )
    }))
    .toSorted((a, b) => rank(a) - rank(b))

/** The first apps and desktops of an account on the New page: a click starts one, or opens the one it has. */
export const WorkspaceChoices = ({
  templates: source,
  workspaces,
  userId
}: {
  templates?: WorkspaceTemplatesRead
  workspaces?: OwnWorkspacesRead
  userId?: string
}) => {
  const t = useTranslations('containerWorkspaces')
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  const failureText = useFailureText()
  const { templates, outdated, failure } = useWorkspaceTemplates(source)
  const { own, outdated: ownOutdated } = useOwnWorkspaces(workspaces, userId)
  const { start, startingId } = useStartTemplate((template, error) => {
    failureText.toast(t('actions.startFailed', { name: template.name }), error)
  })
  // The container that starts now arrives in the list before its page opens, and must not move the rows until then.
  const [held, setHeld] = useState<Choice[] | null>(null)
  if (startingId === null && held) setHeld(null)

  if (failure) return <ChoicesNote>{t('create.loadFailed.title')}</ChoicesNote>
  if (!templates || (templates.length === 0 && outdated)) return <ChoicesLoading count={choiceRows} />
  if (templates.length === 0)
    return administrator ? (
      <MachineChoice
        leading={<ChoiceIcon Icon={IconPlus} />}
        title={t('create.empty.add')}
        href={pagePath('/admin/workspaces/templates/new')}
      />
    ) : (
      <ChoicesNote>{t('create.empty.title')}</ChoicesNote>
    )

  const choices = held ?? choicesOf(templates, own)
  const { shown, more } = firstChoices(choices, choiceRows)
  return (
    <>
      {shown.map(({ template, existing, mayStart }) => {
        const { id, name, image, color } = template
        const row = {
          leading: (
            <WorkspaceIconTile
              imageId={image.id ?? ''}
              name={name}
              color={color}
              className={choiceTileClassName}
              glyphClassName={choiceGlyphClassName}
            />
          ),
          title: name
        }
        if (existing)
          return (
            <MachineChoice
              key={id}
              {...row}
              href={containerWorkspaceHref(existing.id)}
              status={
                <Badge variant={existing.state === 'running' ? 'success' : 'neutral'}>
                  {t(`state.${containerWorkspaceCondition(existing)}`)}
                </Badge>
              }
            />
          )
        // The page of all of them says why this one cannot start.
        if (!mayStart)
          return (
            <MachineChoice
              key={id}
              {...row}
              href={allHref}
            />
          )
        return (
          <MachineChoice
            key={id}
            {...row}
            pending={startingId === id}
            disabled={outdated || ownOutdated || startingId !== null}
            onClick={() => {
              setHeld(choices)
              void start(template)
            }}
          />
        )
      })}
      <MoreChoices
        count={more}
        href={allHref}
      />
    </>
  )
}
