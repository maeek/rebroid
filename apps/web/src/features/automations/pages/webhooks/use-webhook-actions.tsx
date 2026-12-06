'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/hooks/use-toast'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import {
  copyWebhookLinkAction,
  rotateWebhookAction,
  deleteWebhookAction,
  setWebhookEnabledAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  RenameWebhookDialog,
  WebhookChangeDialog,
  WebhookUrlDialog,
  type FinalFocus,
  type WebhookChange
} from './webhook-action-dialogs'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'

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
        description: getDisplayErrorMessage(resolved.reason),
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
