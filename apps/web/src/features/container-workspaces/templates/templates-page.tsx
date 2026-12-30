'use client'

import { useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  deleteWorkspaceTemplateAction,
  deleteWorkspaceTemplatesAction
} from '@/server/orchestrator/container-workspaces/template-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { TemplatesGrid } from './templates-grid'
import { useOfferSwitch, useWorkspaceTemplates, type WorkspaceTemplatesRead } from './use-workspace-templates'
import type { UserGroupOption } from '@/shared/contracts/auth-user'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const none: WorkspaceTemplate[] = []

const Page = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('workspaceTemplates')
  const router = useRouter()
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/admin/workspaces/templates'
        description={t('description')}
        actions={
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={t('add')}
            onClick={() => router.push(pagePath('/admin/workspaces/templates/new'))}
          />
        }
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}

/** One template stays open with the reason when it is refused; several close with one summary. */
const DeleteDialog = ({ templates, onClose }: { templates: readonly WorkspaceTemplate[]; onClose: () => void }) => {
  const t = useTranslations('workspaceTemplates.delete')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const { run, pending, failure, clearFailure } = useAction()
  const count = templates.length
  const bulk = count > 1
  const containers = templates.reduce((total, { management }) => total + (management?.containers ?? 0), 0)
  const close = () => {
    clearFailure()
    onClose()
  }

  const removeOne = async ({ id, name }: WorkspaceTemplate) => {
    unwrapActionResult(await deleteWorkspaceTemplateAction(id))
    await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
    close()
    toast({ title: t('done', { name }), variant: 'success' })
  }
  const removeAll = async () => {
    await runBulkAction(failureText, templates, part => deleteWorkspaceTemplatesAction(part.map(({ id }) => id)), {
      successTitle: t('bulkDone'),
      failureTitle: t('bulkFailed')
    })
    await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
    close()
  }
  const confirm = () => run(() => (bulk ? removeAll() : removeOne(templates[0])))

  return (
    <ConfirmMutationDialog
      open={count > 0}
      title={bulk ? t('bulkTitle', { count }) : t('title', { name: templates[0]?.name ?? '' })}
      description={[
        t(bulk ? 'bulkDescription' : 'description'),
        containers > 0 && t(bulk ? 'bulkContainers' : 'containers', { count: containers })
      ]
        .filter(Boolean)
        .join(' ')}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      error={failure?.message}
      onConfirm={() => void confirm()}
      onOpenChange={open => {
        if (!open) close()
      }}
    />
  )
}

/** Administration → Apps and desktops → Workspaces: what accounts can start containers from. */
export const TemplatesPage = ({
  source,
  groups
}: {
  /** Without it the page is loading, with the templates this browser saw last. */
  source?: WorkspaceTemplatesRead
  groups?: readonly UserGroupOption[]
}) => {
  const t = useTranslations('workspaceTemplates')
  const { templates, outdated, failure } = useWorkspaceTemplates(source)
  const { offer, offerAll, ...offerState } = useOfferSwitch()
  const [deleting, setDeleting] = useState<readonly WorkspaceTemplate[]>([])
  if (failure)
    return (
      <Page>
        <PageLoadFailure
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
          requestId={failure.requestId}
        />
      </Page>
    )
  return (
    <Page>
      <TemplatesGrid
        templates={templates ?? none}
        loading={!templates}
        outdated={outdated}
        groups={groups}
        offerSwitch={{
          ...offerState,
          onOffer: (template, enabled) => void offer(template, enabled),
          onOfferAll: offerAll
        }}
        onDelete={setDeleting}
      />
      <DeleteDialog
        templates={deleting}
        onClose={() => setDeleting([])}
      />
    </Page>
  )
}

export const TemplatesPageLoading = () => <TemplatesPage />
