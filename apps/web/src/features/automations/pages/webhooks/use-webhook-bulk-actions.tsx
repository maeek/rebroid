'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { useValueChange } from '@/hooks/use-value-change'
import { setWebhookEnabledAction, deleteWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { type ActionResult } from '@/shared/actions/action-result'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import type { WebhookEndpointSummary } from '@/shared/contracts/webhooks'

type WebhookBulkPending = 'enable' | 'disable' | 'delete'
type WebhookBulkConfirmation = 'disable' | 'delete'

const webhookCount = (count: number) => `${count} ${count === 1 ? 'webhook' : 'webhooks'}`

const affectedWorkflowsText = (endpoints: readonly WebhookEndpointSummary[]) => {
  const workflows = [...new Set(endpoints.flatMap(endpoint => endpoint.affectedWorkflows ?? []))]
  return workflows.length ? ` Affected workflows: ${workflows.join(', ')}.` : ''
}

/**
 * Bulk enable, disable and delete for the selected webhooks among `rows`, the rows on screen, with one summary toast
 * per action. A row hidden by search leaves the selection, so a bulk action never reaches a row the user cannot see.
 */
export function useWebhookBulkActions(rows: readonly WebhookEndpointSummary[], enabled: boolean) {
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
    action: (endpoint: WebhookEndpointSummary) => Promise<ActionResult<T>>,
    titles: { successTitle: string; failureTitle: string }
  ) {
    if (pendingRef.current || targets.length === 0) return
    pendingRef.current = true
    setPending(kind)
    try {
      const { succeededIds } = await runBulkAction(failureText, targets, action, titles)
      // Keep only the webhooks that failed selected; the rest already have the requested state.
      const failed = new Set(targets.filter(endpoint => !succeededIds.has(endpoint.id)).map(endpoint => endpoint.id))
      deselect(new Set(selected.map(endpoint => endpoint.id).filter(id => !failed.has(id))))
      setConfirmation(null)
      router.refresh()
    } finally {
      pendingRef.current = false
      setPending(null)
    }
  }

  const enableSelected = () =>
    bulk('enable', enableTargets, endpoint => setWebhookEnabledAction(endpoint.id, true), {
      successTitle: 'Selected webhooks enabled',
      failureTitle: 'Some webhooks could not be updated'
    })

  const disableSelected = () =>
    bulk('disable', disableTargets, endpoint => setWebhookEnabledAction(endpoint.id, false), {
      successTitle: 'Selected webhooks disabled',
      failureTitle: 'Some webhooks could not be updated'
    })

  const deleteSelected = () =>
    bulk('delete', selected, endpoint => deleteWebhookAction(endpoint.id), {
      successTitle: 'Selected webhooks deleted',
      failureTitle: 'Some webhooks could not be deleted'
    })

  const request = (kind: WebhookBulkConfirmation, targets: readonly WebhookEndpointSummary[]) => {
    if (!pendingRef.current && targets.length > 0) setConfirmation(kind)
  }

  const count = webhookCount(confirmationTargets.length)
  const dialogCopy =
    confirmation === 'disable'
      ? {
          title: `Disable ${count}?`,
          description:
            'The selected webhooks will stop accepting deliveries for all listeners.' +
            affectedWorkflowsText(disableTargets),
          confirmLabel: `Disable ${count}`,
          pendingLabel: 'Disabling…',
          tone: 'warning' as const
        }
      : {
          title: `Delete ${count}?`,
          description:
            'Delete the selected webhooks and their listeners and revoke their URLs.' + affectedWorkflowsText(selected),
          confirmLabel: `Delete ${count}`,
          pendingLabel: 'Deleting…',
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
