'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { copyText } from '@/lib/clipboard'
import {
  copyWebhookLinkAction,
  rotateWebhookAction,
  deleteWebhookAction,
  setWebhookEnabledAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import {
  RenameWebhookDialog,
  WebhookChangeDialog,
  WebhookUrlDialog,
  type FinalFocus,
  type WebhookChange
} from './webhook-action-dialogs'
import { webhookUrl } from './webhook-url'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'

type ActionTarget = Pick<WebhookEndpoint, 'id' | 'name' | 'enabled' | 'affectedWorkflows'>
export type WebhookMenuAction = {
  /** Stable across languages, for React keys. */
  id: string
  label: string
  select: () => void
  disabled?: boolean
  danger?: boolean
  clipboard?: boolean
}

export function useWebhookActions(enabled: boolean, finalFocus: FinalFocus, inEditor = false) {
  const t = useTranslations('automationPages.webhooks')
  const format = useFormatter()
  const failureText = useFailureText()
  const router = useRouter()
  const [change, setChange] = useState<WebhookChange | null>(null)
  const [rename, setRename] = useState<ActionTarget | null>(null)
  const [url, setUrl] = useState('')
  const rotatedUrl = useRef('')

  async function copy(id: string) {
    const link = copyWebhookLinkAction(id).then(
      result => new URL(unwrapActionResult(result).deliveryPath, window.location.origin).href
    )
    // Start the clipboard write during the gesture while the authorized URL is still being fetched.
    const [resolved, written] = await Promise.allSettled([link, copyText(link)])
    if (resolved.status === 'rejected') {
      toast({
        title: t('actions.copyFailed'),
        ...failureText.toastFields(resolved.reason),
        variant: 'danger'
      })
    } else if (written.status === 'rejected') {
      setUrl(resolved.value)
    } else {
      toast({ title: t('actions.copied'), variant: 'success' })
    }
  }

  function actionsFor(endpoint: ActionTarget): WebhookMenuAction[] {
    const scope = endpoint.affectedWorkflows?.length
      ? t('actions.affectedWorkflows', { workflows: format.list(endpoint.affectedWorkflows) })
      : ''
    const confirm = (id: string, action: WebhookChange): WebhookMenuAction => ({
      ...action,
      id,
      select: () => setChange({ ...action, description: [action.description, scope].filter(Boolean).join(' ') })
    })
    return [
      {
        id: 'copy',
        label: t('actions.copyLink'),
        disabled: !enabled,
        clipboard: true,
        select: () => void copy(endpoint.id)
      },
      ...(!inEditor
        ? [{ id: 'rename', label: t('actions.rename'), disabled: !enabled, select: () => setRename(endpoint) }]
        : []),
      confirm('rotate', {
        label: t('actions.rotate'),
        title: t('actions.rotateTitle'),
        disabled: !enabled,
        description: t('actions.rotateDescription', { name: endpoint.name }),
        confirm: async () => {
          const issued = unwrapActionResult(await rotateWebhookAction(endpoint.id))
          rotatedUrl.current = webhookUrl(issued.capability)
        }
      }),
      confirm('toggle', {
        label: endpoint.enabled ? t('actions.disable') : t('actions.enable'),
        title: endpoint.enabled ? t('actions.disableTitle') : t('actions.enableTitle'),
        disabled: !enabled && !endpoint.enabled,
        description: endpoint.enabled
          ? t('actions.disableDescription', { name: endpoint.name })
          : t('actions.enableDescription', { name: endpoint.name }),
        confirm: async () => {
          unwrapActionResult(await setWebhookEnabledAction({ id: endpoint.id, enabled: !endpoint.enabled }))
          router.refresh()
        }
      }),
      confirm('delete', {
        label: t('actions.delete'),
        title: t('actions.deleteTitle'),
        danger: true,
        description: t('actions.deleteDescription', { name: endpoint.name }),
        confirm: async () => {
          unwrapActionResult(await deleteWebhookAction(endpoint.id))
          if (inEditor) router.replace(pagePath('/automations/webhooks'))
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
