'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { forceOffVirtualMachine } from '@/lib/http/force-off-virtual-machine'
import {
  pauseVirtualMachineAction,
  rebootVirtualMachineAction,
  resetVirtualMachineAction,
  resumeVirtualMachineAction,
  setUpVirtualMachineConsoleAction,
  setVirtualMachineAutostartAction,
  setVirtualMachineKeyboardLayoutAction,
  shutdownVirtualMachineAction,
  shutdownVirtualMachinesAction,
  startVirtualMachineAction,
  startVirtualMachinesAction,
  takeVirtualMachineClipboardAction,
  updateVirtualMachineDetailsAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionError, ActionResultError, type ActionResult } from '@/shared/actions/action-result'
import { bulkFailure, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import {
  applyActionResponse,
  patchMachineSince,
  streamPosition
} from '@/shared/model/virtual-machines/virtual-machine-cache'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import type {
  VirtualMachineActionResponse,
  VirtualMachineAnnotation,
  VirtualMachineKeyboardLayout,
  VirtualMachineLifecycleAction,
  VirtualMachineList,
  VirtualMachineMetadataInput
} from '@/shared/contracts/virtual-machines'

/** How long a shutdown shows as in flight when the stream never reports the machine stopped. */
export const shutdownInFlightTimeoutMs = 120_000

/** One runner serves a page: the in-flight shutdown and the busy requests are its state, so share it down the tree. */
export type VirtualMachineActionRunner = ReturnType<typeof useVirtualMachineActionRunner>

export type VirtualMachineTarget = { hostId: string; uuid: string }

type LifecycleResult = ActionResult<VirtualMachineActionResponse>

/** What a machine is busy with: a lifecycle action or one of the other changes. */
export type VirtualMachineRequest =
  VirtualMachineLifecycleAction | 'autostart' | 'details' | 'consoleSetup' | 'consoleClipboard' | 'keyboardLayout'

const lifecycleActions = {
  start: startVirtualMachineAction,
  resume: resumeVirtualMachineAction,
  shutdown: shutdownVirtualMachineAction,
  'force-off': ({ hostId, uuid }: VirtualMachineTarget) => forceOffVirtualMachine(hostId, uuid),
  pause: pauseVirtualMachineAction,
  reboot: rebootVirtualMachineAction,
  reset: resetVirtualMachineAction
} as const satisfies Record<VirtualMachineLifecycleAction, (target: VirtualMachineTarget) => Promise<unknown>>

const bulkActions = { start: startVirtualMachinesAction, shutdown: shutdownVirtualMachinesAction } as const

/** Force off has a slot of its own: it is the way out of an action that hangs. */
type RequestSlot = 'request' | 'force-off'
const slotOf = (request: VirtualMachineRequest): RequestSlot => (request === 'force-off' ? 'force-off' : 'request')

const isTarget = (target: VirtualMachineTarget) => (machine: VirtualMachineTarget) =>
  machine.hostId === target.hostId && machine.uuid === target.uuid

/**
 * Runs the machine actions and keeps the cached machine list current: the summary an action returns replaces
 * the cached one, unless the live stream has reported the machine since the action was sent. A shutdown stays "in
 * flight" until the stream reports the machine stopped or `shutdownInFlightTimeoutMs` pass, because libvirt accepts
 * the request long before the guest stops. A machine takes one request at a time, except Force off, which may join
 * another one. A failure shows a toast, and the result is returned either way.
 */
export const useVirtualMachineActionRunner = () => {
  const queryClient = useQueryClient()
  const failure = useFailureText()
  const t = useTranslations('virtualMachines.action')
  const [busy, setBusy] = useState<ReadonlyMap<string, VirtualMachineRequest>>(new Map())
  const [shuttingDown, setShuttingDown] = useState<ReadonlySet<string>>(new Set())
  const [expired, setExpired] = useState<ReadonlySet<string>>(new Set())
  const [forcingOff, setForcingOff] = useState<ReadonlySet<string>>(new Set())
  const requests = useRef({ request: new Set<string>(), 'force-off': new Set<string>() })
  /** Requests a Force off overtook: what they return about the machine is older than its result. */
  const overtaken = useRef(new Set<string>())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const pendingShutdowns = useRef(new Map<string, VirtualMachineTarget>())

  const endShutdown = useCallback((key: string) => {
    clearTimeout(timers.current.get(key))
    timers.current.delete(key)
    pendingShutdowns.current.delete(key)
    setShuttingDown(current => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
  }, [])

  const clearExpired = useCallback((key: string) => {
    setExpired(current => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
  }, [])

  const beginShutdown = useCallback(
    (target: VirtualMachineTarget) => {
      const key = hostResourceKey(target)
      clearTimeout(timers.current.get(key))
      pendingShutdowns.current.set(key, target)
      timers.current.set(
        key,
        setTimeout(() => {
          endShutdown(key)
          setExpired(current => new Set(current).add(key))
        }, shutdownInFlightTimeoutMs)
      )
      clearExpired(key)
      setShuttingDown(current => new Set(current).add(key))
    },
    [clearExpired, endShutdown]
  )

  // The stream patches the cache; a machine that reads as stopped ends its shutdown.
  useEffect(() => {
    const cache = queryClient.getQueryCache()
    return cache.subscribe(() => {
      if (pendingShutdowns.current.size === 0) return
      const list = queryClient.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)
      for (const [key, target] of pendingShutdowns.current) {
        const machine = list?.machines.find(isTarget(target))
        if (machine && isVirtualMachineOff(machine.state)) endShutdown(key)
      }
    })
  }, [endShutdown, queryClient])

  useEffect(() => {
    const active = timers.current
    return () => {
      for (const timer of active.values()) clearTimeout(timer)
      active.clear()
    }
  }, [])

  const track = useCallback(
    async <T>(
      target: VirtualMachineTarget,
      request: VirtualMachineRequest,
      operation: () => Promise<ActionResult<T>>,
      /** Gets where the stream was when the request was sent. */
      onSuccess: (data: T, since: number) => void,
      { quiet = false }: { quiet?: boolean } = {}
    ) => {
      const key = hostResourceKey(target)
      const slot = slotOf(request)
      // The controls disable while a request runs; a caller that skips them does not start an overlapping one.
      if (requests.current['force-off'].has(key) || (slot === 'request' && requests.current.request.has(key)))
        return actionError({
          message: 'A request for this machine is still running.',
          code: 'conflict',
          messageKey: 'errors.virtualMachines.requestInFlight'
        })
      requests.current[slot].add(key)
      clearExpired(key)
      if (slot === 'force-off') setForcingOff(current => new Set(current).add(key))
      else setBusy(current => new Map(current).set(key, request))
      const since = streamPosition(queryClient)
      try {
        const result = await operation()
        if (!result.ok) {
          if (!quiet) failure.toast(t(`failure.${request}`), new ActionResultError(result.error))
        } else if (slot === 'request' && overtaken.current.has(key))
          void queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
        else {
          onSuccess(result.data, since)
          if (slot === 'force-off' && requests.current.request.has(key)) overtaken.current.add(key)
        }
        return result
      } finally {
        requests.current[slot].delete(key)
        if (slot === 'force-off')
          setForcingOff(current => {
            const next = new Set(current)
            next.delete(key)
            return next
          })
        else {
          overtaken.current.delete(key)
          setBusy(current => {
            const next = new Map(current)
            next.delete(key)
            return next
          })
        }
      }
    },
    [clearExpired, failure, queryClient, t]
  )

  const applyResponse = useCallback(
    (response: VirtualMachineActionResponse, since: number) => applyActionResponse(queryClient, since, response),
    [queryClient]
  )

  return useMemo(() => {
    const pending = (target: VirtualMachineTarget): VirtualMachineRequest | undefined =>
      forcingOff.has(hostResourceKey(target)) ? 'force-off' : busy.get(hostResourceKey(target))
    const applyLifecycle =
      (target: VirtualMachineTarget, action: VirtualMachineLifecycleAction) =>
      (response: VirtualMachineActionResponse, since: number) => {
        const machine = applyResponse(response, since) ?? response.machine
        if (action === 'shutdown' && !isVirtualMachineOff(machine.state)) beginShutdown(target)
        else endShutdown(hostResourceKey(target))
      }
    return {
      /** Runs a lifecycle action. A shutdown that libvirt accepts stays in flight until the machine stops. */
      run: (target: VirtualMachineTarget, action: VirtualMachineLifecycleAction) =>
        track(
          target,
          action,
          () => lifecycleActions[action]({ hostId: target.hostId, uuid: target.uuid }),
          applyLifecycle(target, action)
        ),
      /**
       * Runs an action on several machines in one request and one toast, and resolves to the machines it worked for.
       * Each is busy until its own result arrives. One that is already busy is left out and counts as failed.
       */
      runMany: async <Target extends VirtualMachineTarget>(
        targets: readonly Target[],
        action: 'start' | 'shutdown'
      ) => {
        const sent: {
          target: VirtualMachineTarget
          resolve: (result: LifecycleResult) => void
          reject: (reason: unknown) => void
        }[] = []
        const settled = Promise.allSettled(
          targets.map(target =>
            track(
              target,
              action,
              () =>
                new Promise<LifecycleResult>((resolve, reject) =>
                  sent.push({ target: { hostId: target.hostId, uuid: target.uuid }, resolve, reject })
                ),
              applyLifecycle(target, action),
              { quiet: true }
            )
          )
        )
        try {
          await runBulkItems(
            sent.map(({ target }) => target),
            bulkActions[action],
            (result, index) => {
              if ('status' in result) sent[index].reject(result.reason)
              else sent[index].resolve(result)
            }
          )
        } catch (error) {
          // Next is leaving the page, such as for sign-in. The machines sent must not stay busy.
          for (const { reject } of sent) reject(error)
          throw error
        }
        const results = await settled
        const count = targets.length
        toast(
          summarizeBulkResults(
            failure,
            results,
            t(`bulkDone.${action}`, { count }),
            t(`bulkFailed.${action}`, { count })
          )
        )
        return targets.filter((_, index) => !bulkFailure(results[index]))
      },
      setAutostart: (target: VirtualMachineTarget, enabled: boolean) =>
        track(
          target,
          'autostart',
          () => setVirtualMachineAutostartAction({ hostId: target.hostId, uuid: target.uuid, enabled }),
          applyResponse
        ),
      updateDetails: (target: VirtualMachineTarget, details: VirtualMachineMetadataInput) =>
        track(
          target,
          'details',
          () => updateVirtualMachineDetailsAction({ hostId: target.hostId, uuid: target.uuid, details }),
          ({ displayName, icon, color, tags, note }: VirtualMachineAnnotation, since) =>
            patchMachineSince(queryClient, since, target, machine => ({
              ...machine,
              displayName,
              icon,
              color,
              tags,
              note
            }))
        ),
      setUpConsole: (target: VirtualMachineTarget) =>
        track(
          target,
          'consoleSetup',
          () => setUpVirtualMachineConsoleAction({ hostId: target.hostId, uuid: target.uuid }),
          () => undefined
        ),
      takeClipboard: (target: VirtualMachineTarget) =>
        track(
          target,
          'consoleClipboard',
          () => takeVirtualMachineClipboardAction({ hostId: target.hostId, uuid: target.uuid }),
          () => undefined
        ),
      setKeyboardLayout: (target: VirtualMachineTarget, keyboardLayout: VirtualMachineKeyboardLayout) =>
        track(
          target,
          'keyboardLayout',
          () => setVirtualMachineKeyboardLayoutAction({ hostId: target.hostId, uuid: target.uuid, keyboardLayout }),
          () => undefined
        ),
      /** What the machine is busy with until its request returns, if anything. */
      pending,
      /** Whether the pending request keeps this action from running. Only a Force off keeps Force off from running. */
      blocks: (target: VirtualMachineTarget, action: VirtualMachineLifecycleAction) =>
        action === 'force-off' ? pending(target) === 'force-off' : pending(target) !== undefined,
      /** Whether a shutdown the machine accepted has yet to finish. */
      shutdownInFlight: (target: VirtualMachineTarget) => shuttingDown.has(hostResourceKey(target)),
      /** Whether an accepted shutdown ran out `shutdownInFlightTimeoutMs` without the machine stopping. */
      shutdownExpired: (target: VirtualMachineTarget) => expired.has(hostResourceKey(target))
    }
  }, [
    applyResponse,
    beginShutdown,
    busy,
    endShutdown,
    expired,
    failure,
    forcingOff,
    queryClient,
    shuttingDown,
    t,
    track
  ])
}
