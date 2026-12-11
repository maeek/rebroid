'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { IconCopy, IconDotsVertical, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { createWebhookAction, removeWebhookListenerAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { WebhookExpiryField, WebhookMethodField } from './method-field'
import { useWebhookActions, type WebhookMenuAction } from './use-webhook-actions'
import { WebhookChangeDialog, WebhookUrlDialog, type Issued } from './webhook-action-dialogs'
import { webhookHref } from './webhook-href'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

export function CreateWebhookDialog({
  disabled = false,
  onCreated
}: {
  disabled?: boolean
  onCreated?: (endpoint: WebhookEndpoint) => void
}) {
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
      setError(getDisplayErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <Dialog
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
        <DialogTrigger asChild>
          <Button
            disabled={disabled}
            variant={onCreated ? 'secondary' : 'primary'}
          >
            {onCreated ? 'Create new webhook' : 'Create webhook'}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create webhook</DialogTitle>
            <DialogDescription>
              {onCreated
                ? 'Name the endpoint to get a URL for your sender.'
                : 'Give the event source a name. You can add workflows as listeners after creation.'}
            </DialogDescription>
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
              label='Name'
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
            <DialogFooter>
              <Button
                type='button'
                variant='secondary'
                disabled={pending}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <MutationButton
                type='submit'
                disabled={!name.trim() || !methods.length}
                pending={pending}
                pendingLabel='Creating…'
              >
                Create webhook
              </MutationButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <WebhookUrlDialog
        continueLabel={onCreated ? 'Continue setup' : undefined}
        url={issued ? new URL('/hooks/' + encodeURIComponent(issued.capability), window.location.origin).href : ''}
        onClose={() => {
          if (issued && onCreated) onCreated(issued.endpoint)
          else if (issued) router.push(webhookHref(issued.endpoint.id))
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
  const lastTrigger = useRef<HTMLButtonElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const fromMenu = useRef<WebhookMenuAction | null>(null)
  const { actionsFor, copy, dialogs } = useWebhookActions(enabled, lastTrigger, true)
  const actions = actionsFor(endpoint)
  const origin = useSyncExternalStore(subscribeToOrigin, clientOrigin, serverOrigin)

  return (
    <div className='grid min-w-0 gap-3'>
      <span className='text-sm font-medium leading-5 touch:text-base/6'>Webhook URL</span>
      <div className='flex min-w-0 items-center gap-2'>
        <div className='flex min-w-0 flex-1 items-center gap-2 rounded-control border border-control-border/35 bg-control py-0.5 pl-3 pr-0.5'>
          <code
            aria-label='Masked webhook URL'
            className='min-w-0 flex-1 select-none truncate text-xs text-foreground-muted'
          >
            {origin}/hooks/••••••••••••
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
            Copy link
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
              aria-label='Webhook actions'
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
                  key={action.label}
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
  label = 'Remove listener'
}: {
  label?: string
  endpointId: string
  listenerId: string
  name: string
  compact?: boolean
}) {
  const router = useRouter()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      {compact ? (
        <RowActionButton
          ref={trigger}
          label={label}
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
          {label}
        </Button>
      )}
      <WebhookChangeDialog
        finalFocus={trigger}
        change={
          open
            ? {
                label,
                danger: true,
                description: `Future deliveries will no longer start this listener for “${name}”.`,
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
