'use client'

import { useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import {
  deleteWorkspaceRegistriesAction,
  deleteWorkspaceRegistryAction,
  refreshWorkspaceRegistriesAction,
  saveWorkspaceRegistryAction
} from '@/server/orchestrator/container-workspaces/registry-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { RegistriesGrid } from './registries-grid'
import { RegistryDialog } from './registry-dialog'
import type { WorkspaceRegistries, WorkspaceRegistry } from '@/shared/contracts/container-workspaces'
import type { PageRead, Streamed } from '@/shared/model/streamed'

const Page = ({ onAdd, children }: { onAdd: () => void; children: ReactNode }) => {
  const t = useTranslations('workspaceTemplates.registries')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/admin/workspaces/registries'
        description={t('description')}
        actions={
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={t('add')}
            onClick={onAdd}
          />
        }
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}

/** One registry stays open with the reason when it is refused; several close with one summary. */
const DeleteDialog = ({
  registries,
  onClose,
  onDeleted
}: {
  registries: readonly WorkspaceRegistry[]
  onClose: () => void
  onDeleted: (ids: ReadonlySet<string>) => void
}) => {
  const t = useTranslations('workspaceTemplates.registries.delete')
  const failureText = useFailureText()
  const { run, pending, failure, clearFailure } = useAction()
  const count = registries.length
  const bulk = count > 1
  // One workspace uses one image, so no workspace is counted twice.
  const templates = registries.reduce((total, registry) => total + registry.templates, 0)
  const close = () => {
    clearFailure()
    onClose()
  }
  const removeOne = async ({ id, name }: WorkspaceRegistry) => {
    unwrapActionResult(await deleteWorkspaceRegistryAction(id))
    onDeleted(new Set([id]))
    close()
    toast({ title: t('done', { name }), variant: 'success' })
  }
  const removeAll = async () => {
    const { succeededIds } = await runBulkAction(
      failureText,
      registries,
      part => deleteWorkspaceRegistriesAction(part.map(({ id }) => id)),
      { successTitle: t('bulkDone'), failureTitle: t('bulkFailed') }
    )
    onDeleted(succeededIds)
    close()
  }
  const confirm = () => run(() => (bulk ? removeAll() : removeOne(registries[0])))
  return (
    <ConfirmMutationDialog
      open={count > 0}
      title={bulk ? t('bulkTitle', { count }) : t('title', { name: registries[0]?.name ?? '' })}
      description={t(bulk ? 'bulkDescription' : 'description', { count: templates })}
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

const none: ReadonlySet<string> = new Set()

/** Administration → Apps and desktops → Image registries: where the images of workspaces come from. */
export const RegistriesPage = ({
  source
}: {
  /** Without it the page is loading. */
  source?: Streamed<PageRead<WorkspaceRegistries>>
}) => {
  const t = useTranslations('workspaceTemplates.registries')
  const failureText = useFailureText()
  const { data: read } = useStreamed(source)
  // Kept apart from the list, because one can be added before the list is read.
  const [saved, setSaved] = useState<readonly WorkspaceRegistry[]>([])
  const [deletedIds, setDeletedIds] = useState(none)
  /** `new` for the dialog without a registry. */
  const [editing, setEditing] = useState<WorkspaceRegistry | 'new' | null>(null)
  const [deleting, setDeleting] = useState<readonly WorkspaceRegistry[]>([])
  const [busyIds, setBusyIds] = useState(none)

  const listed = read?.ok ? read.data.registries : []
  const registries = [
    ...listed.map(registry => saved.find(({ id }) => id === registry.id) ?? registry),
    ...saved.filter(({ id }) => !listed.some(registry => registry.id === id))
  ].filter(({ id }) => !deletedIds.has(id))

  const store = (registry: WorkspaceRegistry) =>
    setSaved(current =>
      current.some(({ id }) => id === registry.id)
        ? current.map(entry => (entry.id === registry.id ? registry : entry))
        : [...current, registry]
    )
  const keep = (registry: WorkspaceRegistry) => {
    store(registry)
    toast({ title: t('saved', { name: registry.name, count: registry.images }), variant: 'success' })
  }
  const refresh = async ({ id, name, url }: WorkspaceRegistry) => {
    setBusyIds(new Set([id]))
    try {
      const result = await saveWorkspaceRegistryAction(id, url)
      if (!result.ok) throw new ActionResultError(result.error)
      keep(result.data)
    } catch (error) {
      failureText.toast(t('refreshFailed', { name }), error)
    } finally {
      setBusyIds(none)
    }
  }
  const refreshAll = async (targets: readonly WorkspaceRegistry[]) => {
    setBusyIds(new Set(targets.map(({ id }) => id)))
    try {
      const { succeededIds } = await runBulkAction(
        failureText,
        targets,
        part => refreshWorkspaceRegistriesAction(part.map(({ id, url }) => ({ id, url }))),
        { successTitle: t('bulk.refreshed'), failureTitle: t('bulk.refreshFailed') },
        result => {
          if ('ok' in result && result.ok) store(result.data)
        }
      )
      return succeededIds
    } finally {
      setBusyIds(none)
    }
  }

  return (
    <Page onAdd={() => setEditing('new')}>
      {read && !read.ok ? (
        <PageLoadFailure
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
          requestId={read.failure.requestId}
        />
      ) : (
        <RegistriesGrid
          loading={!read}
          registries={{ builtInImages: read?.data.builtInImages ?? 0, registries }}
          busyIds={busyIds}
          onRefresh={registry => void refresh(registry)}
          onRefreshAll={refreshAll}
          onEdit={setEditing}
          onDelete={setDeleting}
        />
      )}
      <RegistryDialog
        registry={editing === 'new' ? null : editing}
        open={editing !== null}
        onOpenChange={open => {
          if (!open) setEditing(null)
        }}
        onSaved={registry => {
          keep(registry)
          setEditing(null)
        }}
      />
      <DeleteDialog
        registries={deleting}
        onClose={() => setDeleting([])}
        onDeleted={ids => setDeletedIds(current => new Set([...current, ...ids]))}
      />
    </Page>
  )
}

export const RegistriesPageLoading = () => <RegistriesPage />
