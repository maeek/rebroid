'use client'

import { useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { deleteWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { TemplatesGrid } from './templates-grid'
import { useOfferSwitch, useWorkspaceTemplates } from './use-workspace-templates'
import type { UserGroupOption } from '@/shared/contracts/auth-user'
import type { WorkspaceTemplate, WorkspaceTemplates } from '@/shared/contracts/container-workspaces'

const Page = ({ loading = false, children }: { loading?: boolean; children: ReactNode }) => {
  const t = useTranslations('workspaceTemplates')
  const router = useRouter()
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/admin/workspaces'
        description={t('description')}
        actions={
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={t('add')}
            disabled={loading}
            onClick={() => router.push(pagePath('/admin/workspaces/new'))}
          />
        }
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}

const DeleteDialog = ({ template, onClose }: { template: WorkspaceTemplate | null; onClose: () => void }) => {
  const t = useTranslations('workspaceTemplates.delete')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const containers = template?.management?.containers ?? 0
  const close = () => {
    setFailure(null)
    onClose()
  }

  const remove = async ({ id, name }: WorkspaceTemplate) => {
    setPending(true)
    setFailure(null)
    try {
      const result = await deleteWorkspaceTemplateAction(id)
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
      close()
      toast({ title: t('done', { name }), variant: 'success' })
    } finally {
      setPending(false)
    }
  }

  return (
    <ConfirmMutationDialog
      open={template !== null}
      title={t('title', { name: template?.name ?? '' })}
      description={[t('description'), containers > 0 && t('containers', { count: containers })]
        .filter(Boolean)
        .join(' ')}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      error={failure ? failureText.message(new ActionResultError(failure)) : undefined}
      onConfirm={() => {
        if (template) void remove(template)
      }}
      onOpenChange={open => {
        if (!open) close()
      }}
    />
  )
}

/** Administration → Apps and desktops → Workspaces: what accounts can start containers from. */
export const TemplatesPage = ({
  templates: initial,
  groups
}: {
  templates: WorkspaceTemplates
  groups: readonly UserGroupOption[]
}) => {
  const templates = useWorkspaceTemplates(initial)
  const { offer, pendingId, savedId } = useOfferSwitch()
  const [deleting, setDeleting] = useState<WorkspaceTemplate | null>(null)
  return (
    <Page>
      <TemplatesGrid
        templates={templates}
        groups={groups}
        offerSwitch={{ pendingId, savedId, onOffer: (template, enabled) => void offer(template, enabled) }}
        onDelete={setDeleting}
      />
      <DeleteDialog
        template={deleting}
        onClose={() => setDeleting(null)}
      />
    </Page>
  )
}

const nothing = () => undefined

export const TemplatesPageLoading = () => (
  <Page loading>
    <TemplatesGrid
      templates={[]}
      groups={[]}
      loading
      offerSwitch={{ pendingId: null, savedId: null, onOffer: nothing }}
      onDelete={nothing}
    />
  </Page>
)
