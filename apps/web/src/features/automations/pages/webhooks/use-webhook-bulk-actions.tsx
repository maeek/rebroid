'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { useValueChange } from '@/hooks/use-value-change'
import { deleteWebhooksAction, setWebhooksEnabledAction } from '@/server/orchestrator/automations/webhook-actions'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import type { ActionResult } from '@/shared/actions/action-result'
import type { WebhookEndpointSummary } from '@/shared/contracts/webhooks'

type WebhookBulkPending = 'enable' | 'disable' | 'delete'
type WebhookBulkConfirmation = 'disable' | 'delete'

const affectedWorkflows = (endpoints: readonly WebhookEndpointSummary[]) => [
  ...new Set(endpoints.flatMap(endpoint => endpoint.affectedWorkflows ?? []))
]

/**
 * Bulk enable, disable and delete for the selected webhooks among `rows`, the rows on screen, with one summary toast
 * per action. A row hidden by search leaves the selection, so a bulk action never reaches a row the user cannot see.
 */
export function useWebhookBulkActions(rows: readonly WebhookEndpointSummary[], enabled: boolean) {
  const t = useTranslations('automationPages.webhooks')
  const format = useFormatter()
  const failureText = useFailureText()
  const router = useRouter()
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(rows)
  const [pending, setPending] = useState<WebhookBulkPending | null>(null)
  const [confirmation, setConfirmation] = useState<WebhookBulkConfirmation | null>(null)
  const pendingRef = useRef(false)
  const selected = rows.filter(endpoint => selectedIds.has(endpoint.id))
  // Rows offer Enable only while workflows are enabled, and only for disabled webhooks; Disable only for enabled ones.
  const enableTargets = enabled ? selected.filter(endpoint => !endpoint.enabled) : []
  const disableTargets = selected.filter(endpoint => endpoint.enabled)
  const confirmationTargets = confirmation === 'disable' ? disableTargets : selected
  // Close the confirmation once nothing it would act on is still selected, instead of offering to act on 0 webhooks.
  useValueChange([confirmationTargets.length === 0], () => {
    if (confirmationTargets.length === 0) setConfirmation(null)
  })

  async function bulk<T>(
    kind: WebhookBulkPending,
    targets: readonly WebhookEndpointSummary[],
    action: (ids: string[]) => Promise<ActionResult<ActionResult<T>[]>>,
    titles: { successTitle: string; failureTitle: string }
  ) {
    if (pendingRef.current || targets.length === 0) return
    pendingRef.current = true
    setPending(kind)
    try {
      const { succeededIds } = await runBulkAction(
        failureText,
        targets,
        items => action(items.map(endpoint => endpoint.id)),
        titles
      )
      // Keep only the webhooks that failed selected; the rest already have the requested state.
      const failed = new Set(targets.filter(endpoint => !succeededIds.has(endpoint.id)).map(endpoint => endpoint.id))
      deselect(new Set(selected.map(endpoint => endpoint.id).filter(id => !failed.has(id))))
      setConfirmation(null)
      // A change refreshes the page itself. A failed request may have changed webhooks without saying so.
      if (failed.size) router.refresh()
    } finally {
      pendingRef.current = false
      setPending(null)
    }
  }

  const enableSelected = () =>
    bulk('enable', enableTargets, ids => setWebhooksEnabledAction(ids, true), {
      successTitle: t('bulk.enabled'),
      failureTitle: t('bulk.updateFailed')
    })

  const disableSelected = () =>
    bulk('disable', disableTargets, ids => setWebhooksEnabledAction(ids, false), {
      successTitle: t('bulk.disabled'),
      failureTitle: t('bulk.updateFailed')
    })

  const deleteSelected = () =>
    bulk('delete', selected, deleteWebhooksAction, {
      successTitle: t('bulk.deleted'),
      failureTitle: t('bulk.deleteFailed')
    })

  const request = (kind: WebhookBulkConfirmation, targets: readonly WebhookEndpointSummary[]) => {
    if (!pendingRef.current && targets.length > 0) setConfirmation(kind)
  }

  const count = confirmationTargets.length
  const withScope = (description: string, endpoints: readonly WebhookEndpointSummary[]) => {
    const workflows = affectedWorkflows(endpoints)
    return workflows.length
      ? description + ' ' + t('actions.affectedWorkflows', { workflows: format.list(workflows) })
      : description
  }
  const dialogCopy =
    confirmation === 'disable'
      ? {
          title: t('bulk.disableTitle', { count }),
          description: withScope(t('bulk.disableDescription'), disableTargets),
          confirmLabel: t('bulk.disableConfirm', { count }),
          pendingLabel: t('bulk.disabling'),
          tone: 'warning' as const
        }
      : {
          title: t('bulk.deleteTitle', { count }),
          description: withScope(t('bulk.deleteDescription'), selected),
          confirmLabel: t('bulk.deleteConfirm', { count }),
          pendingLabel: t('bulk.deleting'),
          tone: 'danger' as const
        }
  const confirmDialog = (
    <ConfirmMutationDialog
      open={confirmation !== null && confirmationTargets.length > 0}
      {...dialogCopy}
      pending={pending !== null && pending === confirmation}
      onOpenChange={open => {
        if (!open) setConfirmation(null)
      }}
      onConfirm={() => void (confirmation === 'disable' ? disableSelected() : deleteSelected())}
    />
  )

  return {
    selectedIds,
    setSelectedIds,
    selected,
    pending,
    canEnable: enableTargets.length > 0,
    canDisable: disableTargets.length > 0,
    enableSelected: () => void enableSelected(),
    requestDisableSelected: () => request('disable', disableTargets),
    requestDeleteSelected: () => request('delete', selected),
    confirmDialog
  }
}
