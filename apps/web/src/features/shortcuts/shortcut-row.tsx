'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useHydrated } from '@/hooks/use-hydrated'
import { useValueChange } from '@/hooks/use-value-change'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff } from '@/lib/http/bff'
import { runShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { missingShortcutInputs } from '@/shared/model/shortcut-inputs'
import { isDeviceShortcutTarget } from '@/shared/model/shortcut-target'
import { deviceWorkflowRunsPath } from '@/shared/model/workflows/machine-runs-path'
import { useAutomationRunEvents } from '@/shared/ui/automation/use-automation-run-events'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import { ShortcutItemButton, type ShortcutItemActions } from './shortcut-item-button'
import type { ApplicationWorkflowRun } from '@/shared/contracts/application-workflow-history'
import type { AutomationRunStatus } from '@/shared/contracts/automation'
import type {
  ReviewedShortcutInputs,
  ShortcutInputReview,
  WorkflowShortcut
} from '@/shared/contracts/workflow-shortcut'
import type { Route } from 'next'

type Invocation = { key: string; runId?: string; viewerHref?: Route | null; runHref?: Route | null }

const runEndpoint = (target: WorkflowShortcut['target'], runId: string) => {
  const run = encodeURIComponent(runId)
  return isDeviceShortcutTarget(target)
    ? `${deviceWorkflowRunsPath(target.targetDeviceId)}/${run}`
    : `/api/bff/automations/runs/${run}/status`
}

/** A device lists its own runs. For any other machine the answer to the run says where it is, if the account may look. */
const runHrefFor = (target: WorkflowShortcut['target'], { runId, runHref }: Invocation) => {
  if (!runId) return null
  if (!isDeviceShortcutTarget(target)) return runHref ?? null
  const deviceHref = target.kind === 'managed' ? appResourceHref : externalDeviceHref
  return deviceHref(target.targetDeviceId, 'workflows', { run: runId })
}

function runOutcomeKey(completed: boolean, failed: boolean) {
  if (completed) return 'completed'
  return failed ? 'failed' : 'canceled'
}

function createInvocationKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // LAN HTTP deployments expose getRandomValues but may omit randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function remember(key: string, value: Invocation | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
  } catch {
    /* The current page can still follow the run when browser storage is disabled. */
  }
}

const isStoredHref = (href: unknown): href is Route | null | undefined =>
  href === undefined ||
  href === null ||
  (typeof href === 'string' &&
    href.startsWith('/') &&
    new URL(href, window.location.origin).origin === window.location.origin)

function readInvocation(key: string): Invocation | null {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (!stored || typeof stored !== 'object') return null
    const { key: invocationKey, runId, viewerHref, runHref } = stored as Record<string, unknown>
    if (typeof invocationKey !== 'string' || (runId !== undefined && typeof runId !== 'string')) return null
    if (!isStoredHref(viewerHref) || !isStoredHref(runHref)) return null
    return { key: invocationKey, runId, viewerHref, runHref }
  } catch {
    return null
  }
}

export function ShortcutRow({
  shortcut,
  ownerId,
  onStale,
  ...actions
}: ShortcutItemActions & {
  shortcut: WorkflowShortcut
  ownerId: string
  onStale?: () => void
}) {
  const t = useTranslations('shortcuts.row')
  const failureText = useFailureText()
  const router = useRouter()
  const storageKey = JSON.stringify(['workflow-shortcut', ownerId, shortcut.id, shortcut.revision])
  const hydrated = useHydrated()
  // The last invocation lives in browser storage, which is only readable after hydration.
  const stored = useMemo(() => (hydrated ? readInvocation(storageKey) : null), [hydrated, storageKey])
  const [local, setLocal] = useState<{ storageKey: string; invocation: Invocation | null }>()
  const invocation = local?.storageKey === storageKey ? local.invocation : stored
  const setInvocation = (next: Invocation | null) => setLocal({ storageKey, invocation: next })
  const [pending, setPending] = useState(false)
  const [review, setReview] = useState<ShortcutInputReview>()
  const runButton = useRef<HTMLButtonElement>(null)
  const [actionError, setError] = useState('')
  const interrupted = local?.storageKey !== storageKey && stored !== null && !stored.runId
  const error = actionError || (interrupted ? t('interrupted') : '')
  const [revoked, setRevoked] = useState(false)
  const [needsConnection, setNeedsConnection] = useState(false)
  const [snapshot, setSnapshot] = useState<{ id: string; status: AutomationRunStatus }>()
  const locked = useRef(false)
  const origin = useRef<string | null>(null)
  const runId = invocation?.runId
  const serverStatus = snapshot && snapshot.id === runId ? snapshot.status : 'queued'
  const feed = useAutomationRunEvents(
    { id: runId ?? '', status: serverStatus },
    !!runId && isActiveRunStatus(serverStatus)
  )
  const active = !!runId && isActiveRunStatus(feed.status)
  useVisibilityAwareInterval({
    enabled: active && !feed.connected,
    intervalMs: 5000,
    task: async signal => {
      if (!runId) return
      try {
        const refreshed = await getBff<Pick<ApplicationWorkflowRun, 'id' | 'status'>>(
          runEndpoint(shortcut.target, runId),
          signal
        )
        if (!signal.aborted) setSnapshot({ id: refreshed.id, status: refreshed.status })
      } catch (cause) {
        if (
          signal.aborted ||
          !(cause instanceof ActionResultError) ||
          !['unauthenticated', 'forbidden', 'not_found'].includes(cause.failure.code)
        )
          return
        origin.current = null
        setError(t('unavailable'))
        setInvocation(null)
        remember(storageKey, null)
      }
    }
  })
  useValueChange([storageKey], () => {
    setRevoked(false)
    setReview(undefined)
    setNeedsConnection(false)
    setError('')
  })
  useEffect(() => {
    origin.current = null
  }, [storageKey])
  // A later interaction takes precedence over a delayed viewer handoff.
  useEffect(() => {
    if (!pending && !active) return
    const stay = () => {
      origin.current = null
    }
    const visibility = () => {
      if (document.hidden) stay()
    }
    document.addEventListener('pointerdown', stay, true)
    document.addEventListener('keydown', stay, true)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', stay)
    window.addEventListener('blur', stay)
    return () => {
      document.removeEventListener('pointerdown', stay, true)
      document.removeEventListener('keydown', stay, true)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', stay)
      window.removeEventListener('blur', stay)
    }
  }, [pending, active])
  useEffect(() => {
    if (!runId || active) return
    remember(storageKey, null)
    if (
      feed.status === 'success' &&
      invocation?.viewerHref &&
      origin.current === window.location.href &&
      !document.hidden
    ) {
      origin.current = null
      router.push(invocation.viewerHref)
    }
  }, [active, feed.status, invocation, router, runId, storageKey])
  async function run(reviewed?: ReviewedShortcutInputs) {
    if (locked.current || active || revoked) return
    locked.current = true
    const request = invocation && !invocation.runId ? invocation : { key: createInvocationKey() }
    origin.current = window.location.href
    setPending(true)
    setNeedsConnection(false)
    setError('')
    setInvocation(request)
    remember(storageKey, request)
    try {
      const result = await runShortcutAction(shortcut.id, shortcut.revision, request.key, reviewed)
      if (!result.ok) {
        setError(failureText.message(new ActionResultError(result.error)))
        if (result.error.fieldErrors?.attachmentId) {
          setNeedsConnection(true)
          setReview(undefined)
        } else if (result.error.code === 'conflict') onStale?.()
        if (result.error.code === 'forbidden' || result.error.code === 'not_found') {
          setRevoked(true)
          setReview(undefined)
        }
        if (!['internal', 'upstream_unavailable', 'upstream_error'].includes(result.error.code)) {
          setInvocation(null)
          remember(storageKey, null)
        }
        return
      }
      if ('review' in result.data) {
        setReview(result.data.review)
        if (!invocation || invocation.runId) remember(storageKey, null)
        if (reviewed) setError(t('reviewChanged'))
        return
      }
      setReview(undefined)
      const accepted = { ...request, ...result.data }
      remember(storageKey, accepted)
      setInvocation(accepted)
    } catch {
      setError(t('connectionInterrupted'))
    } finally {
      locked.current = false
      setPending(false)
    }
  }
  const hasConsole = shortcut.target.kind === 'virtual-machine'
  const runHref = invocation && runHrefFor(shortcut.target, invocation)
  const summary = [
    shortcut.workflowName === shortcut.name
      ? t('onTarget', { target: shortcut.targetName })
      : t('workflowOnTarget', { workflow: shortcut.workflowName, target: shortcut.targetName }),
    shortcut.target.kind === 'managed' && shortcut.target.startPolicy === 'start-if-needed' ? t('startsApp') : '',
    shortcut.inputSettings?.askBeforeRun ? t('reviewsInputs') : '',
    shortcut.presentation === 'open-viewer-on-success' ? t(hasConsole ? 'opensConsole' : 'opensViewer') : t('staysHere')
  ]
    .filter(Boolean)
    .join(' · ')
  const completed = feed.status === 'success'
  const closeReview = () => {
    if (pending) return
    setReview(undefined)
    if (!error) {
      setInvocation(null)
      remember(storageKey, null)
    }
  }
  return (
    <li className='min-w-0 py-0.5'>
      <ShortcutItemButton
        {...actions}
        buttonRef={runButton}
        name={shortcut.name}
        summary={summary}
        busy={pending || active}
        revoked={revoked}
        onRun={() => void run()}
      />
      {review ? (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) closeReview()
          }}
        >
          <DialogContent finalFocus={() => runButton.current}>
            <DialogHeader>
              <DialogTitle>{t('reviewTitle', { name: shortcut.name })}</DialogTitle>
              <DialogDescription>
                {t('reviewDescription', { workflow: review.workflow.name, target: shortcut.targetName })}
              </DialogDescription>
            </DialogHeader>
            <form
              className='grid gap-4'
              onSubmit={event => {
                event.preventDefault()
                if (!missingShortcutInputs(review.workflow, review.values).length)
                  void run({
                    values: review.values,
                    inputRevision: review.workflow.inputRevision ?? 0,
                    attachmentId: review.attachmentId
                  })
              }}
            >
              <fieldset
                disabled={pending}
                className='grid gap-3'
              >
                <WorkflowRunInputs
                  inputs={review.workflow.inputs}
                  configuredSecrets={review.workflow.configuredSecrets}
                  values={review.values}
                  onChange={values => setReview({ ...review, values })}
                />
              </fieldset>
              {error ? (
                <Notice
                  tone='danger'
                  title={error}
                />
              ) : null}
              <DialogActions
                cancelVariant='outline'
                onCancel={closeReview}
                pending={pending}
                pendingLabel={t('starting')}
                disabled={!!missingShortcutInputs(review.workflow, review.values).length}
                submitLabel={t('runWorkflow')}
              />
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
      {!review && (error || pending || runId) ? (
        <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2 text-sm'>
          {pending ? <span role='status'>{t('queuing')}</span> : null}
          {error ? (
            <span
              role='alert'
              className='text-danger'
            >
              {error}
            </span>
          ) : null}
          {needsConnection && shortcut.target.kind === 'external' ? (
            <Button
              asChild
              size='sm'
              variant='link'
              className='min-h-11 px-0'
            >
              <Link href={externalDeviceHref(shortcut.target.targetDeviceId, 'connection')}>{t('openConnection')}</Link>
            </Button>
          ) : null}
          {runId ? (
            <>
              {active ? (
                <WorkflowRunProgress
                  runId={runId}
                  status={feed.status}
                  events={feed.events}
                  stopping={false}
                  streamError={feed.streamError}
                />
              ) : (
                <span role='status'>{t(runOutcomeKey(completed, feed.status === 'failed'))}</span>
              )}
              {runHref ? (
                <Button
                  asChild
                  size='sm'
                  variant='link'
                  className='min-h-11 px-0'
                >
                  <Link
                    href={runHref}
                    prefetch={false}
                  >
                    {t('viewRun')}
                  </Link>
                </Button>
              ) : null}
              {completed && invocation?.viewerHref ? (
                <Button
                  asChild
                  size='sm'
                  variant='link'
                  className='min-h-11 px-0'
                >
                  <Link
                    href={invocation.viewerHref}
                    prefetch={false}
                  >
                    {t(hasConsole ? 'openConsole' : 'openViewer')}
                  </Link>
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
