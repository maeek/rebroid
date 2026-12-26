'use client'

import { useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  deleteWorkspaceRegistryAction,
  saveWorkspaceRegistryAction
} from '@/server/orchestrator/container-workspaces/registry-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RegistriesGrid } from './registries-grid'
import { RegistryDialog } from './registry-dialog'
import type { WorkspaceRegistries, WorkspaceRegistry } from '@/shared/contracts/container-workspaces'

const Page = ({ onAdd, children }: { onAdd?: () => void; children: ReactNode }) => {
  const t = useTranslations('workspaceTemplates.registries')
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/admin/workspaces/registries'
        description={t('description')}
        actions={
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={t('add')}
            disabled={!onAdd}
            onClick={onAdd}
          />
        }
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}

const DeleteDialog = ({
  registry,
  onClose,
  onDeleted
}: {
  registry: WorkspaceRegistry | null
  onClose: () => void
  onDeleted: (id: string) => void
}) => {
  const t = useTranslations('workspaceTemplates.registries.delete')
  const failureText = useFailureText()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const close = () => {
    setFailure(null)
    onClose()
  }
  const remove = async ({ id, name }: WorkspaceRegistry) => {
    setPending(true)
    setFailure(null)
    try {
      const result = await deleteWorkspaceRegistryAction(id)
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      onDeleted(id)
      close()
      toast({ title: t('done', { name }), variant: 'success' })
    } finally {
      setPending(false)
    }
  }
  return (
    <ConfirmMutationDialog
      open={registry !== null}
      title={t('title', { name: registry?.name ?? '' })}
      description={t('description', { count: registry?.templates ?? 0 })}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      error={failure ? failureText.message(new ActionResultError(failure)) : undefined}
      onConfirm={() => {
        if (registry) void remove(registry)
      }}
      onOpenChange={open => {
        if (!open) close()
      }}
    />
  )
}

/** Administration → Apps and desktops → Image registries: where the images of workspaces come from. */
export const RegistriesPage = ({ registries: initial }: { registries: WorkspaceRegistries }) => {
  const t = useTranslations('workspaceTemplates.registries')
  const failureText = useFailureText()
  const [registries, setRegistries] = useState(initial.registries)
  /** `new` for the dialog without a registry. */
  const [editing, setEditing] = useState<WorkspaceRegistry | 'new' | null>(null)
  const [deleting, setDeleting] = useState<WorkspaceRegistry | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const keep = (saved: WorkspaceRegistry) => {
    setRegistries(current =>
      current.some(({ id }) => id === saved.id)
        ? current.map(registry => (registry.id === saved.id ? saved : registry))
        : [...current, saved]
    )
    toast({ title: t('saved', { name: saved.name, count: saved.images }), variant: 'success' })
  }
  const refresh = async ({ id, name, url }: WorkspaceRegistry) => {
    setBusyId(id)
    try {
      const result = await saveWorkspaceRegistryAction(id, url)
      if (!result.ok) throw new ActionResultError(result.error)
      keep(result.data)
    } catch (error) {
      failureText.toast(t('refreshFailed', { name }), error)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Page onAdd={() => setEditing('new')}>
      <RegistriesGrid
        registries={{ ...initial, registries }}
        busyId={busyId}
        onRefresh={registry => void refresh(registry)}
        onEdit={setEditing}
        onDelete={setDeleting}
      />
      <RegistryDialog
        registry={editing === 'new' ? null : editing}
        open={editing !== null}
        onOpenChange={open => {
          if (!open) setEditing(null)
        }}
        onSaved={saved => {
          keep(saved)
          setEditing(null)
        }}
      />
      <DeleteDialog
        registry={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={id => setRegistries(current => current.filter(registry => registry.id !== id))}
      />
    </Page>
  )
}

const nothing = () => undefined

export const RegistriesPageLoading = () => (
  <Page>
    <RegistriesGrid
      loading
      registries={{ builtInImages: 0, registries: [] }}
      busyId={null}
      onRefresh={nothing}
      onEdit={nothing}
      onDelete={nothing}
    />
  </Page>
)
