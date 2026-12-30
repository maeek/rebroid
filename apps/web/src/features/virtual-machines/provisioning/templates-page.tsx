'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { deleteVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { TemplatesGrid } from './templates-grid'
import { machineTemplatesQueryKey, useMachineTemplates, type MachineTemplatesRead } from './use-machine-templates'
import type { NewMachineHosts } from './use-machine-host'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

const none: VirtualMachineTemplate[] = []

const TemplatesInventoryPage = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('virtualMachines.templates')
  const router = useRouter()
  return (
    <VmInventoryPage
      page='/admin/virtual-machines/templates'
      description={t('description')}
      refresh={false}
      actions={
        <PageHeaderActionButton
          size='sm'
          icon={IconPlus}
          label={t('new')}
          onClick={() => router.push(pagePath('/admin/virtual-machines/templates/new'))}
        />
      }
    >
      {children}
    </VmInventoryPage>
  )
}

/** Administration → Virtual machines → Templates: what people who may create machines can create. */
export const TemplatesPage = ({
  source,
  hosts: hostsSource
}: {
  /** Without it the page is loading, with the templates this browser saw last. */
  source?: MachineTemplatesRead
  hosts?: NewMachineHosts
}) => {
  const t = useTranslations('virtualMachines.templates')
  const queryClient = useQueryClient()
  const { templates, outdated, failure: loadFailure } = useMachineTemplates(source)
  const { data: hosts } = useStreamed(hostsSource)
  const hostNames = useMemo(
    () => (hosts?.ok ? Object.fromEntries(hosts.data.map(host => [host.id, host.name])) : undefined),
    [hosts]
  )
  const [deleting, setDeleting] = useState<VirtualMachineTemplate | null>(null)
  const { run, pending, failure, clearFailure } = useAction()

  const remove = (template: VirtualMachineTemplate) =>
    run(async () => {
      unwrapActionResult(await deleteVirtualMachineTemplateAction(template.id))
      await queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      setDeleting(null)
      toast({ title: t('delete.done', { name: template.name }), variant: 'success' })
    })

  return (
    <TemplatesInventoryPage>
      {loadFailure ? (
        <PageLoadFailure
          title={t('loadFailureTitle')}
          failure={loadFailure}
        />
      ) : (
        <ActionsWait waiting={outdated}>
          <TemplatesGrid
            mode='manage'
            templates={templates ?? none}
            loading={!templates}
            hostNames={hostNames}
            onDelete={template => {
              clearFailure()
              setDeleting(template)
            }}
          />
        </ActionsWait>
      )}
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('delete.title', { name: deleting?.name ?? '' })}
        description={t('delete.description')}
        confirmLabel={t('delete.confirm')}
        pendingLabel={t('delete.pending')}
        pending={pending}
        error={failure?.message}
        onConfirm={() => {
          if (deleting) void remove(deleting)
        }}
        onOpenChange={open => {
          if (!open) setDeleting(null)
        }}
      />
    </TemplatesInventoryPage>
  )
}

export const TemplatesPageLoading = () => <TemplatesPage />
