'use client'

import { useEffect, useRef, useState } from 'react'
import { IconPencil, IconPlayerPlayFilled } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { focusRingClassName } from '@/components/ui/surface'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { runShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { useAutomationRunEvents } from '@/shared/ui/automation/use-automation-run-events'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import type { ApplicationWorkflowRun } from '@/shared/contracts/application-workflow-history'
import type { AutomationRunStatus } from '@/shared/contracts/automation'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

type Invocation = { key: string; runId?: string; viewerHref?: string | null }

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

function readInvocation(key: string): Invocation | null {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (!stored || typeof stored !== 'object') return null
    const { key: invocationKey, runId, viewerHref } = stored as Record<string, unknown>
    if (typeof invocationKey !== 'string' || (runId !== undefined && typeof runId !== 'string')) return null
    if (
      viewerHref !== undefined &&
      viewerHref !== null &&
      (typeof viewerHref !== 'string' ||
        !viewerHref.startsWith('/') ||
        new URL(viewerHref, window.location.origin).origin !== window.location.origin)
    )
      return null
    return { key: invocationKey, runId, viewerHref }
  } catch {
    return null
  }
}

export function ShortcutRow({
  shortcut,
  ownerId,
  onStale,
  onEdit
}: {
  shortcut: WorkflowShortcut
  ownerId: string
  onStale?: () => void
  onEdit: (trigger: HTMLButtonElement) => void
}) {
  const router = useRouter()
  const storageKey = JSON.stringify(['workflow-shortcut', ownerId, shortcut.id, shortcut.revision])
  const [invocation, setInvocation] = useState<Invocation | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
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
        const target = encodeURIComponent(shortcut.target.targetDeviceId)
        const endpoint = `/api/bff/devices/${target}/workflow-runs/${encodeURIComponent(runId)}`
        const refreshed = await getBff<ApplicationWorkflowRun>(endpoint, signal)
        if (!signal.aborted) setSnapshot({ id: refreshed.id, status: refreshed.status })
      } catch (cause) {
        if (
          signal.aborted ||
          !(cause instanceof ActionResultError) ||
          !['unauthenticated', 'forbidden', 'not_found'].includes(cause.failure.code)
        )
          return
        origin.current = null
        setError('This run is no longer available.')
        setInvocation(null)
        remember(storageKey, null)
      }
    }
  })
  useEffect(() => {
    const stored = readInvocation(storageKey)
    setInvocation(stored)
    setRevoked(false)
    setNeedsConnection(false)
    setError(stored && !stored.runId ? 'The last request was interrupted. Tap again to check it.' : '')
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
  async function run() {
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
      const result = await runShortcutAction(shortcut.id, shortcut.revision, request.key)
      if (!result.ok) {
        setError(getDisplayErrorMessage(new ActionResultError(result.error)))
        if (result.error.fieldErrors?.attachmentId) setNeedsConnection(true)
        else if (result.error.code === 'conflict') onStale?.()
        if (result.error.code === 'forbidden' || result.error.code === 'not_found') setRevoked(true)
        if (!['internal', 'upstream_unavailable', 'upstream_error'].includes(result.error.code)) {
          setInvocation(null)
          remember(storageKey, null)
        }
        return
      }
      const accepted = { ...request, ...result.data }
      remember(storageKey, accepted)
      setInvocation(accepted)
    } catch {
      setError('Connection interrupted. Tap again to check this run.')
    } finally {
      locked.current = false
      setPending(false)
    }
  }
  const summary = [
    shortcut.workflowName === shortcut.name
      ? `On ${shortcut.targetName}`
      : `${shortcut.workflowName} on ${shortcut.targetName}`,
    shortcut.target.kind === 'managed' && shortcut.target.startPolicy === 'start-if-needed' ? 'Starts app' : '',
    shortcut.presentation === 'open-viewer-on-success' ? 'Opens viewer' : 'Stays on this page'
  ]
    .filter(Boolean)
    .join(' · ')
  const completed = feed.status === 'success'
  const targetHref = shortcut.target.kind === 'managed' ? appResourceHref : externalDeviceHref
  const historyHref = targetHref(shortcut.target.targetDeviceId, 'workflows')
  return (
    <li className='min-w-0 py-1'>
      <div className='flex items-center gap-1'>
        <button
          type='button'
          className={cn(
            focusRingClassName,
            'group flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-control px-1.5 py-2 text-start hover:bg-control-hover disabled:cursor-default'
          )}
          onClick={() => void run()}
          disabled={pending || active || revoked}
          aria-label={`Run ${shortcut.name}. ${summary}`}
        >
          <span className='grid size-8 shrink-0 place-items-center rounded-control bg-accent text-accent-foreground'>
            <IconPlayerPlayFilled
              aria-hidden
              className='size-4'
            />
          </span>
          <span className='grid min-w-0 gap-0.5'>
            <span className='text-sm font-medium leading-5 [overflow-wrap:anywhere]'>{shortcut.name}</span>
            <span className='text-xs leading-4 text-foreground-muted [overflow-wrap:anywhere]'>{summary}</span>
          </span>
        </button>
        <Button
          size='icon-md'
          variant='bare'
          className='size-11 text-foreground-muted'
          aria-label={`Edit ${shortcut.name}`}
          disabled={pending || active}
          onClick={event => onEdit(event.currentTarget)}
        >
          <IconPencil aria-hidden />
        </Button>
      </div>
      {error || pending || runId ? (
        <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2 text-sm'>
          {pending ? <span role='status'>Queuing…</span> : null}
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
              <Link href={externalDeviceHref(shortcut.target.targetDeviceId, 'connection')}>Open connection</Link>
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
                <span role='status'>
                  {completed ? 'Completed' : feed.status === 'failed' ? 'Run failed' : 'Canceled'}
                </span>
              )}
              <Button
                asChild
                size='sm'
                variant='link'
                className='min-h-11 px-0'
              >
                <Link
                  href={historyHref + '&' + new URLSearchParams({ run: runId }).toString()}
                  prefetch={false}
                >
                  View run
                </Link>
              </Button>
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
                    Open viewer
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
