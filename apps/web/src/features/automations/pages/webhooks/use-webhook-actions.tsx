'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
import {
  copyWebhookLinkAction,
  rotateWebhookAction,
  deleteWebhookAction,
  setWebhookEnabledAction
} from '@/server/orchestrator/automations/webhook-actions'
import { type ActionResult, unwrapActionResult } from '@/shared/actions/action-result'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import {
  RenameWebhookDialog,
  WebhookChangeDialog,
  WebhookUrlDialog,
  type FinalFocus,
  type WebhookChange
} from './webhook-action-dialogs'
import type { WebhookEndpoint, WebhookEndpointSummary } from '@/shared/contracts/webhooks'

type ActionTarget = Pick<WebhookEndpoint, 'id' | 'name' | 'enabled' | 'affectedWorkflows'>
export type WebhookMenuAction = {
  label: string
  select: () => void
  disabled?: boolean
  danger?: boolean
  clipboard?: boolean
}

async function writeWebhookUrl(url: Promise<string>) {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    await navigator.clipboard.writeText(await url)
    return
  }
  // Start the clipboard write during the gesture while the authorized URL is still being fetched.
  const text = url.then(value => new Blob([value], { type: 'text/plain' }))
  // The browser can reject clipboard permission before consuming the deferred ClipboardItem.
  void text.catch(() => undefined)
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })])
}

export function useWebhookActions(enabled: boolean, finalFocus: FinalFocus, inEditor = false) {
  const router = useRouter()
  const [change, setChange] = useState<WebhookChange | null>(null)
  const [rename, setRename] = useState<ActionTarget | null>(null)
  const [url, setUrl] = useState('')
  const rotatedUrl = useRef('')

  async function copy(id: string) {
    const link = copyWebhookLinkAction(id).then(
      result => new URL(unwrapActionResult(result).deliveryPath, window.location.origin).href
    )
    const [resolved, written] = await Promise.allSettled([link, writeWebhookUrl(link)])
    if (resolved.status === 'rejected') {
      toast({
        title: 'Could not copy webhook link',
        ...failureToastFields(resolved.reason),
        variant: 'danger'
      })
    } else if (written.status === 'rejected') {
      setUrl(resolved.value)
    } else {
      toast({ title: 'Webhook link copied', variant: 'success' })
    }
  }

  function actionsFor(endpoint: ActionTarget): WebhookMenuAction[] {
    const scope = endpoint.affectedWorkflows?.length
      ? ` Affected workflows: ${endpoint.affectedWorkflows.join(', ')}.`
      : ''
    const confirm = (action: WebhookChange): WebhookMenuAction => ({
      ...action,
      select: () => setChange({ ...action, description: action.description + scope })
    })
    return [
      { label: 'Copy link', disabled: !enabled, clipboard: true, select: () => void copy(endpoint.id) },
      ...(!inEditor ? [{ label: 'Rename webhook', disabled: !enabled, select: () => setRename(endpoint) }] : []),
      confirm({
        label: 'Rotate URL',
        disabled: !enabled,
        description: `Senders using the old URL for “${endpoint.name}” will need its replacement.`,
        confirm: async () => {
          const issued = unwrapActionResult(await rotateWebhookAction(endpoint.id))
          rotatedUrl.current = new URL('/hooks/' + encodeURIComponent(issued.capability), window.location.origin).href
        }
      }),
      confirm({
        label: endpoint.enabled ? 'Disable webhook' : 'Enable webhook',
        disabled: !enabled && !endpoint.enabled,
        description: endpoint.enabled
          ? `“${endpoint.name}” will stop accepting deliveries for all listeners.`
          : `“${endpoint.name}” will accept deliveries again.`,
        confirm: async () => {
          unwrapActionResult(await setWebhookEnabledAction(endpoint.id, !endpoint.enabled))
          router.refresh()
        }
      }),
      confirm({
        label: 'Delete webhook',
        danger: true,
        description: `Delete “${endpoint.name}” and its listeners and revoke its URL.`,
        confirm: async () => {
          unwrapActionResult(await deleteWebhookAction(endpoint.id))
          if (inEditor) router.replace('/automations/webhooks')
          router.refresh()
        }
      })
    ]
  }

  const dialogs = (
    <>
      {rename && (
        <RenameWebhookDialog
          endpoint={rename}
          finalFocus={finalFocus}
          onClosed={() => setRename(null)}
        />
      )}
      <WebhookChangeDialog
        change={change}
        onDismiss={() => setChange(null)}
        finalFocus={finalFocus}
        onClosed={() => {
          if (rotatedUrl.current) {
            setUrl(rotatedUrl.current)
            rotatedUrl.current = ''
          }
        }}
      />
      <WebhookUrlDialog
        url={url}
        finalFocus={finalFocus}
        onClose={() => setUrl('')}
      />
    </>
  )
  return { actionsFor, copy, dialogs }
}

type WebhookBulkPending = 'enable' | 'disable' | 'delete'

const webhookCount = (count: number) => `${count} ${count === 1 ? 'webhook' : 'webhooks'}`

/** Bulk enable, disable and delete for the selected webhooks, with one summary toast per action. */
export function useWebhookBulkActions(endpoints: readonly WebhookEndpointSummary[], enabled: boolean) {
  const router = useRouter()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [pending, setPending] = useState<WebhookBulkPending | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const pendingRef = useRef(false)
  // Webhooks deleted elsewhere drop out of the selection.
  const selected = endpoints.filter(endpoint => selectedIds.has(endpoint.id))
  // Rows offer Enable only while workflows are enabled, and only for disabled webhooks; Disable only for enabled ones.
  const canEnable = enabled && selected.some(endpoint => !endpoint.enabled)
  const canDisable = selected.some(endpoint => endpoint.enabled)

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
      const { succeededIds } = await runBulkAction(targets, action, titles)
      // Keep only the webhooks that failed selected; the rest already have the requested state.
      const failed = new Set(targets.filter(endpoint => !succeededIds.has(endpoint.id)).map(endpoint => endpoint.id))
      const settled = new Set(selected.map(endpoint => endpoint.id).filter(id => !failed.has(id)))
      setSelectedIds(current => new Set([...current].filter(id => !settled.has(id))))
      if (kind === 'delete') setDeleteOpen(false)
      router.refresh()
    } finally {
      pendingRef.current = false
      setPending(null)
    }
  }

  const setSelectedEnabled = (value: boolean) => {
    if (value && !enabled) return
    return bulk(
      value ? 'enable' : 'disable',
      selected.filter(endpoint => endpoint.enabled !== value),
      endpoint => setWebhookEnabledAction(endpoint.id, value),
      {
        successTitle: value ? 'Selected webhooks enabled' : 'Selected webhooks disabled',
        failureTitle: 'Some webhooks could not be updated'
      }
    )
  }

  const deleteSelected = () =>
    bulk('delete', selected, endpoint => deleteWebhookAction(endpoint.id), {
      successTitle: 'Selected webhooks deleted',
      failureTitle: 'Some webhooks could not be deleted'
    })

  const affectedWorkflows = [...new Set(selected.flatMap(endpoint => endpoint.affectedWorkflows ?? []))]
  const deleteDialog = (
    <ConfirmMutationDialog
      open={deleteOpen}
      title={`Delete ${webhookCount(selected.length)}?`}
      description={
        'Delete the selected webhooks and their listeners and revoke their URLs.' +
        (affectedWorkflows.length ? ` Affected workflows: ${affectedWorkflows.join(', ')}.` : '')
      }
      confirmLabel={`Delete ${webhookCount(selected.length)}`}
      pendingLabel='Deleting…'
      pending={pending === 'delete'}
      onOpenChange={open => {
        if (!open) setDeleteOpen(false)
      }}
      onConfirm={() => void deleteSelected()}
    />
  )

  return {
    selectedIds,
    setSelectedIds,
    selected,
    pending,
    canEnable,
    canDisable,
    enableSelected: () => void setSelectedEnabled(true),
    disableSelected: () => void setSelectedEnabled(false),
    requestDeleteSelected: () => {
      if (selected.length > 0) setDeleteOpen(true)
    },
    deleteDialog
  }
}
