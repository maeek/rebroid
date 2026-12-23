'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { IconCopy, IconDotsVertical, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { RowActionButton } from '@/components/ui/row-actions'
import { useFailureText } from '@/hooks/use-failure-text'
import { createWebhookAction, removeWebhookListenerAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { WebhookExpiryField, WebhookMethodField } from './method-field'
import { useWebhookActions, type WebhookMenuAction } from './use-webhook-actions'
import { WebhookChangeDialog, WebhookUrlDialog, type Issued } from './webhook-action-dialogs'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

export function CreateWebhookDialog({
  disabled = false,
  onCreated
}: {
  disabled?: boolean
  onCreated?: (endpoint: WebhookEndpoint) => void
}) {
  const t = useTranslations('automationPages.webhooks')
  const failureText = useFailureText()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [expiresAt, setExpiresAt] = useState<string | null>(null)
  const [methods, setMethods] = useState<WebhookMethod[]>(['POST'])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [issued, setIssued] = useState<Issued | null>(null)
  async function submit() {
    setPending(true)
    setError('')
    try {
      const result = unwrapActionResult(await createWebhookAction(name.trim(), methods, expiresAt))
      setIssued(result)
      setOpen(false)
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <ResponsiveDialog
        open={open}
        onOpenChange={next => {
          if (!pending) {
            setName('')
            setMethods(['POST'])
            setExpiresAt(null)
            setError('')
            setOpen(next)
          }
        }}
      >
        <ResponsiveDialogTrigger asChild>
          <Button
            disabled={disabled}
            variant={onCreated ? 'secondary' : 'primary'}
          >
            {onCreated ? t('create.newAction') : t('create.action')}
          </Button>
        </ResponsiveDialogTrigger>
        <ResponsiveDialogContent drawerClassName='max-h-[92dvh]'>
          <ResponsiveDialogBody>
            <DialogHeader>
              <ResponsiveDialogTitle>{t('create.title')}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                {onCreated ? t('create.descriptionInline') : t('create.description')}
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
                  value={name}
                  onChange={event => setName(event.target.value)}
                  name='name'
                  maxLength={100}
                  required
                  autoComplete='off'
                />
              </FormField>
              <WebhookMethodField
                disabled={pending}
                value={methods}
                onChange={setMethods}
              />
              <WebhookExpiryField
                value={expiresAt}
                onChange={setExpiresAt}
              />
              {error && (
                <Notice
                  tone='danger'
                  title={error}
                />
              )}
              <DialogActions
                onCancel={() => setOpen(false)}
                disabled={!name.trim() || !methods.length}
                pending={pending}
                pendingLabel={t('create.creating')}
                submitLabel={t('create.action')}
              />
            </form>
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
      <WebhookUrlDialog
        continueLabel={onCreated ? t('create.continue') : undefined}
        url={issued ? new URL('/hooks/' + encodeURIComponent(issued.capability), window.location.origin).href : ''}
        onClose={() => {
          if (issued && onCreated) onCreated(issued.endpoint)
          else if (issued) router.push(pagePath('/automations/webhooks/[id]', { id: issued.endpoint.id }))
          setIssued(null)
          router.refresh()
        }}
      />
    </>
  )
}

const subscribeToOrigin = () => () => {}
const clientOrigin = () => window.location.origin
const serverOrigin = () => ''

export function EndpointActions({ endpoint, enabled }: { endpoint: WebhookEndpoint; enabled: boolean }) {
  const t = useTranslations('automationPages.webhooks')
  const lastTrigger = useRef<HTMLButtonElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const fromMenu = useRef<WebhookMenuAction | null>(null)
  const { actionsFor, copy, dialogs } = useWebhookActions(enabled, lastTrigger, true)
  const actions = actionsFor(endpoint)
  const origin = useSyncExternalStore(subscribeToOrigin, clientOrigin, serverOrigin)

  return (
    <div className='grid min-w-0 gap-3'>
      <span className='text-sm font-medium leading-5 touch:text-base/6'>{t('endpoint.url')}</span>
      <div className='flex min-w-0 items-center gap-2'>
        <div className='flex min-w-0 flex-1 items-center gap-2 rounded-control border border-control-border/35 bg-control py-0.5 pl-3 pr-0.5'>
          <code
            aria-label={t('endpoint.maskedUrl')}
            className='min-w-0 flex-1 select-none truncate text-xs text-foreground-muted'
          >
            {`${origin}/hooks/••••••••••••`}
          </code>
          <Button
            type='button'
            size='sm'
            variant='secondary'
            disabled={!enabled}
            onClick={event => {
              lastTrigger.current = event.currentTarget
              void copy(endpoint.id)
            }}
          >
            <IconCopy
              aria-hidden
              className='size-4'
            />
            {t('actions.copyLink')}
          </Button>
        </div>
        <DropdownMenu
          onOpenChangeComplete={open => {
            if (!open && fromMenu.current) {
              lastTrigger.current = menuTrigger.current
              fromMenu.current.select()
              fromMenu.current = null
            }
          }}
        >
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuTrigger}
              type='button'
              variant='secondary'
              size='icon-md'
              className='touch:size-11'
              aria-label={t('endpoint.actions')}
            >
              <IconDotsVertical
                aria-hidden
                className='size-4'
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            {actions
              .filter(action => !action.clipboard)
              .map(action => (
                <DropdownMenuItem
                  key={action.id}
                  disabled={action.disabled}
                  className={action.danger ? 'text-danger' : undefined}
                  onSelect={() => {
                    fromMenu.current = action
                  }}
                >
                  {action.label}
                </DropdownMenuItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {dialogs}
    </div>
  )
}

export function RemoveListener({
  endpointId,
  listenerId,
  name,
  compact = false,
  label
}: {
  label?: string
  endpointId: string
  listenerId: string
  name: string
  compact?: boolean
}) {
  const t = useTranslations('automationPages.webhooks')
  const router = useRouter()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const actionLabel = label ?? t('removeListener.action')
  return (
    <>
      {compact ? (
        <RowActionButton
          ref={trigger}
          label={actionLabel}
          variant='danger-ghost'
          className='max-lg:size-11'
          onClick={() => setOpen(true)}
        >
          <IconTrash
            aria-hidden
            className='size-4'
          />
        </RowActionButton>
      ) : (
        <Button
          ref={trigger}
          type='button'
          size='sm'
          variant='danger-ghost'
          onClick={() => setOpen(true)}
        >
          {actionLabel}
        </Button>
      )}
      <WebhookChangeDialog
        finalFocus={trigger}
        change={
          open
            ? {
                label: actionLabel,
                title: t('removeListener.title'),
                danger: true,
                description: t('removeListener.description', { name }),
                confirm: async () => {
                  unwrapActionResult(await removeWebhookListenerAction(endpointId, listenerId))
                  router.refresh()
                }
              }
            : null
        }
        onDismiss={() => setOpen(false)}
      />
    </>
  )
}
