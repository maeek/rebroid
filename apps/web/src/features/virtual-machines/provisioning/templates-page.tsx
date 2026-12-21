'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { deleteVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { TemplatesGrid } from './templates-grid'
import { machineTemplatesQueryKey, useMachineTemplates } from './use-machine-templates'
import type { VirtualMachineTemplate, VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'

const TemplatesInventoryPage = ({ loading = false, children }: { loading?: boolean; children: React.ReactNode }) => {
  const t = useTranslations('virtualMachines.templates')
  const tSection = useTranslations('virtualMachines.admin.pools.page')
  const router = useRouter()
  return (
    <VmInventoryPage
      section={{ label: tSection('section') }}
      title={t('title')}
      description={t('description')}
      refresh={false}
      actions={
        <PageHeaderActionButton
          size='sm'
          icon={IconPlus}
          label={t('new')}
          disabled={loading}
          onClick={() => router.push('/virtual-machines/templates/new')}
        />
      }
    >
      {children}
    </VmInventoryPage>
  )
}

/** Administration → Virtual machines → Templates: what people who may create machines can create. */
export const TemplatesPage = ({
  initial,
  hostNames
}: {
  initial: VirtualMachineTemplateList
  hostNames: Record<string, string>
}) => {
  const t = useTranslations('virtualMachines.templates')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const query = useMachineTemplates(initial)
  const [deleting, setDeleting] = useState<VirtualMachineTemplate | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)

  const remove = async (template: VirtualMachineTemplate) => {
    setPending(true)
    setFailure(null)
    try {
      const result = await deleteVirtualMachineTemplateAction(template.id)
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      await queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      setDeleting(null)
      toast({ title: t('delete.done', { name: template.name }), variant: 'success' })
    } finally {
      setPending(false)
    }
  }

  return (
    <TemplatesInventoryPage>
      <TemplatesGrid
        mode='manage'
        templates={query.data?.templates ?? []}
        hostNames={hostNames}
        onDelete={template => {
          setFailure(null)
          setDeleting(template)
        }}
      />
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('delete.title', { name: deleting?.name ?? '' })}
        description={t('delete.description')}
        confirmLabel={t('delete.confirm')}
        pendingLabel={t('delete.pending')}
        pending={pending}
        error={failure ? failureText.message(new ActionResultError(failure)) : undefined}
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

export const TemplatesPageLoading = () => (
  <TemplatesInventoryPage loading>
    <TemplatesGrid
      mode='manage'
      templates={[]}
      loading
    />
  </TemplatesInventoryPage>
)
