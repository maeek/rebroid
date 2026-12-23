'use client'

import { useRef, useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { renameWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { SecretReveal } from '@/shared/ui/secret-reveal'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'
export type Issued = { endpoint: WebhookEndpoint; capability: string }
export type FinalFocus = ComponentProps<typeof ResponsiveDialogContent>['finalFocus']
export function WebhookUrlDialog({
  url,
  continueLabel,
  onClose,
  finalFocus
}: {
  url: string
  continueLabel?: string
  onClose: () => void
  finalFocus?: FinalFocus
}) {
  const t = useTranslations('automationPages.webhooks.urlDialog')
  return (
    <ResponsiveDialog
      open={Boolean(url)}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <ResponsiveDialogContent finalFocus={finalFocus}>
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <SecretReveal value={url} />
          <DialogFooter>
            <CopyButton
              value={url}
              label={t('copy')}
            />
            <Button onClick={onClose}>{continueLabel ?? t('done')}</Button>
          </DialogFooter>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

export type WebhookChange = {
  label: string
  title: string
  description: string
  confirm: () => Promise<void>
  disabled?: boolean
  danger?: boolean
}

export function WebhookChangeDialog({
  change,
  onDismiss,
  finalFocus,
  onClosed
}: {
  change: WebhookChange | null
  onDismiss: () => void
  finalFocus: FinalFocus
  onClosed?: () => void
}) {
  const t = useTranslations('automationPages.webhooks')
  const failureText = useFailureText()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    if (!change || pending) return
    setPending(true)
    setError('')
    try {
      await change.confirm()
      onDismiss()
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <ConfirmMutationDialog
      open={change !== null}
      onOpenChange={open => {
        if (!open) onDismiss()
      }}
      onClosed={() => {
        setError('')
        onClosed?.()
      }}
      finalFocus={finalFocus}
      title={change?.title ?? ''}
      description={change?.description}
      confirmLabel={change?.label ?? ''}
      pendingLabel={t('saving')}
      pending={pending}
      error={error}
      tone={change?.danger ? 'danger' : 'warning'}
      onConfirm={() => void confirm()}
    />
  )
}

export function RenameWebhookDialog({
  endpoint,
  onClosed,
  finalFocus
}: {
  endpoint: Pick<WebhookEndpoint, 'id' | 'name'>
  onClosed: () => void
  finalFocus: FinalFocus
}) {
  const t = useTranslations('automationPages.webhooks')
  const failureText = useFailureText()
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(true)
  const [name, setName] = useState(endpoint.name)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    if (!name.trim() || pending) return
    setPending(true)
    setError('')
    try {
      unwrapActionResult(await renameWebhookAction(endpoint.id, name.trim()))
      setOpen(false)
      router.refresh()
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) setOpen(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) onClosed()
      }}
    >
      <ResponsiveDialogContent
        initialFocus={inputRef}
        finalFocus={finalFocus}
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle>{t('rename.title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {t('rename.description', { name: endpoint.name })}
            </ResponsiveDialogDescription>
          </DialogHeader>
          <form
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void submit()
            }}
          >
            <FormField
              layout='vertical'
              label={t('create.name')}
              required
            >
              <Input
                name='name'
                ref={inputRef}
                required
                maxLength={100}
                autoComplete='off'
                value={name}
                onFocus={event => event.currentTarget.select()}
                onChange={event => setName(event.target.value)}
              />
            </FormField>
            {error && (
              <Notice
                tone='danger'
                title={error}
              />
            )}
            <DialogActions
              onCancel={() => setOpen(false)}
              disabled={!name.trim() || name.trim() === endpoint.name}
              pending={pending}
              pendingLabel={t('saving')}
              submitLabel={t('rename.save')}
            />
          </form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
