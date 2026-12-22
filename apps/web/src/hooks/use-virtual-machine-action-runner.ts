'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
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
  startVirtualMachineAction,
  updateVirtualMachineDetailsAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionError, ActionResultError, type ActionResult } from '@/shared/actions/action-result'
import { isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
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

/** What a machine is busy with: a lifecycle action or one of the other changes. */
export type VirtualMachineRequest =
  VirtualMachineLifecycleAction | 'autostart' | 'details' | 'consoleSetup' | 'keyboardLayout'

const lifecycleActions = {
  start: startVirtualMachineAction,
  resume: resumeVirtualMachineAction,
  shutdown: shutdownVirtualMachineAction,
  'force-off': forceOffVirtualMachine,
  pause: pauseVirtualMachineAction,
  reboot: rebootVirtualMachineAction,
  reset: resetVirtualMachineAction
} as const satisfies Record<VirtualMachineLifecycleAction, (hostId: string, uuid: string) => Promise<unknown>>

/** Force off has a slot of its own: it is the way out of an action that hangs. */
type RequestSlot = 'request' | 'force-off'
const slotOf = (request: VirtualMachineRequest): RequestSlot => (request === 'force-off' ? 'force-off' : 'request')

const keyOf = ({ hostId, uuid }: VirtualMachineTarget) => `${hostId}/${uuid}`

const isTarget = (target: VirtualMachineTarget) => (machine: VirtualMachineTarget) =>
  machine.hostId === target.hostId && machine.uuid === target.uuid

const patchMachine = (
  list: VirtualMachineList | undefined,
  target: VirtualMachineTarget,
  patch: (machine: VirtualMachineList['machines'][number]) => VirtualMachineList['machines'][number]
) => {
  if (!list) return list
  const matches = isTarget(target)
  return { ...list, machines: list.machines.map(machine => (matches(machine) ? patch(machine) : machine)) }
}

/**
 * Runs the machine actions and keeps the cached machine list current: the summary an action returns replaces
 * the cached one, and the live stream corrects it afterwards. A shutdown stays "in flight" until the stream reports
 * the machine stopped or `shutdownInFlightTimeoutMs` pass, because libvirt accepts the request long before the guest
 * stops. A machine takes one request at a time, except Force off, which may join another one. A failure shows a toast,
 * and the result is returned either way.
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
      const key = keyOf(target)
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
      onSuccess: (data: T) => void
    ) => {
      const key = keyOf(target)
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
      try {
        const result = await operation()
        if (!result.ok) failure.toast(t(`failure.${request}`), new ActionResultError(result.error))
        else if (slot === 'request' && overtaken.current.has(key))
          void queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
        else {
          onSuccess(result.data)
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
    ({ host, machine }: VirtualMachineActionResponse) => {
      queryClient.setQueryData<VirtualMachineList>(virtualMachineListQueryKey, list =>
        list
          ? {
              hosts: list.hosts.map(status => (status.hostId === host.hostId ? host : status)),
              machines: list.machines.map(candidate =>
                candidate.hostId === machine.hostId && candidate.uuid === machine.uuid ? machine : candidate
              )
            }
          : list
      )
    },
    [queryClient]
  )

  return useMemo(() => {
    const pending = (target: VirtualMachineTarget): VirtualMachineRequest | undefined =>
      forcingOff.has(keyOf(target)) ? 'force-off' : busy.get(keyOf(target))
    return {
      /** Runs a lifecycle action. A shutdown that libvirt accepts stays in flight until the machine stops. */
      run: (target: VirtualMachineTarget, action: VirtualMachineLifecycleAction) =>
        track(
          target,
          action,
          () => lifecycleActions[action](target.hostId, target.uuid),
          response => {
            applyResponse(response)
            if (action === 'shutdown' && !isVirtualMachineOff(response.machine.state)) beginShutdown(target)
            else endShutdown(keyOf(target))
          }
        ),
      setAutostart: (target: VirtualMachineTarget, enabled: boolean) =>
        track(
          target,
          'autostart',
          () => setVirtualMachineAutostartAction(target.hostId, target.uuid, enabled),
          applyResponse
        ),
      updateDetails: (target: VirtualMachineTarget, details: VirtualMachineMetadataInput) =>
        track(
          target,
          'details',
          () => updateVirtualMachineDetailsAction(target.hostId, target.uuid, details),
          ({ displayName, icon, tags, note }: VirtualMachineAnnotation) =>
            queryClient.setQueryData<VirtualMachineList>(virtualMachineListQueryKey, list =>
              patchMachine(list, target, machine => ({ ...machine, displayName, icon, tags, note }))
            )
        ),
      setUpConsole: (target: VirtualMachineTarget) =>
        track(
          target,
          'consoleSetup',
          () => setUpVirtualMachineConsoleAction(target.hostId, target.uuid),
          () => undefined
        ),
      setKeyboardLayout: (target: VirtualMachineTarget, keyboardLayout: VirtualMachineKeyboardLayout) =>
        track(
          target,
          'keyboardLayout',
          () => setVirtualMachineKeyboardLayoutAction(target.hostId, target.uuid, keyboardLayout),
          () => undefined
        ),
      /** What the machine is busy with until its request returns, if anything. */
      pending,
      /** Whether the pending request keeps this action from running. Only a Force off keeps Force off from running. */
      blocks: (target: VirtualMachineTarget, action: VirtualMachineLifecycleAction) =>
        action === 'force-off' ? pending(target) === 'force-off' : pending(target) !== undefined,
      /** Whether a shutdown the machine accepted has yet to finish. */
      shutdownInFlight: (target: VirtualMachineTarget) => shuttingDown.has(keyOf(target)),
      /** Whether an accepted shutdown ran out `shutdownInFlightTimeoutMs` without the machine stopping. */
      shutdownExpired: (target: VirtualMachineTarget) => expired.has(keyOf(target))
    }
  }, [applyResponse, beginShutdown, busy, endShutdown, expired, forcingOff, queryClient, shuttingDown, track])
}
