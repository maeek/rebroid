'use client'

import { useCallback, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  adoptVirtualMachineAction,
  assignVirtualMachineOwnerAction,
  releaseVirtualMachineAction
} from '@/server/orchestrator/virtual-machines/actions/adoption-actions'
import { ActionResultError, type ActionResult } from '@/shared/actions/action-result'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { ownerName } from '@/shared/model/machines/virtual-machine-owners'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import type {
  VirtualMachineAnnotation,
  VirtualMachineList,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

type Target = Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'name' | 'displayName'>

export type AdoptDetails = {
  ownerUserId: string
  displayName: string | null
  icon: VirtualMachineAnnotation['icon']
  color: VirtualMachineAnnotation['color']
}

/**
 * Adopts, transfers and releases machines, keeps the cached machine list current and says what happened. A failure
 * toasts and is returned, so a dialog can stay open; adopting that saved the owner but not the name says so.
 */
export const useMachineOwnership = (accounts: readonly VirtualMachineAccount[]) => {
  const queryClient = useQueryClient()
  const failure = useFailureText()
  const t = useTranslations('virtualMachines.admin')
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const patch = useCallback(
    (target: Target, annotation: VirtualMachineAnnotation) =>
      queryClient.setQueryData<VirtualMachineList>(virtualMachineListQueryKey, list =>
        list
          ? {
              ...list,
              machines: list.machines.map(machine =>
                machine.hostId === target.hostId && machine.uuid === target.uuid
                  ? {
                      ...machine,
                      ownerUserId: annotation.ownerUserId,
                      displayName: annotation.displayName,
                      icon: annotation.icon,
                      color: annotation.color,
                      tags: annotation.tags,
                      note: annotation.note
                    }
                  : machine
              )
            }
          : list
      ),
    [queryClient]
  )

  const run = useCallback(
    async <T>(
      target: Target,
      failureTitle: string,
      operation: () => Promise<ActionResult<T>>,
      onSuccess: (data: T) => void
    ) => {
      setPendingKey(`${target.hostId}/${target.uuid}`)
      try {
        const result = await operation()
        if (result.ok) onSuccess(result.data)
        else failure.toast(failureTitle, new ActionResultError(result.error))
        return result
      } finally {
        setPendingKey(null)
      }
    },
    [failure]
  )

  const label = useCallback(
    (ownerUserId: string | null) => (ownerUserId ? (ownerName(accounts, ownerUserId) ?? ownerUserId) : ''),
    [accounts]
  )

  return useMemo(
    () => ({
      pending: (target: Pick<Target, 'hostId' | 'uuid'>) => pendingKey === `${target.hostId}/${target.uuid}`,
      adopt: (target: Target, details: AdoptDetails) =>
        run(
          target,
          t('failure.adopt'),
          () => adoptVirtualMachineAction({ hostId: target.hostId, uuid: target.uuid, ...details }),
          ({ annotation, details: saved, detailsError }) => {
            patch(target, annotation)
            const name = annotation.displayName ?? virtualMachineName(target)
            const owner = label(annotation.ownerUserId)
            if (saved === 'saved') {
              toast({
                title: t('toast.adopted', { name }),
                description: t('toast.adoptedDescription', { owner }),
                variant: 'success'
              })
              return
            }
            toast({
              title: t('toast.adoptedPartial', { name }),
              description: t('toast.adoptedPartialDescription', {
                owner,
                reason: detailsError ? failure.message(new ActionResultError(detailsError)) : ''
              }),
              variant: 'warning'
            })
          }
        ),
      assign: (target: Target, ownerUserId: string) =>
        run(
          target,
          t('failure.assign'),
          () => assignVirtualMachineOwnerAction({ hostId: target.hostId, uuid: target.uuid, ownerUserId }),
          annotation => {
            patch(target, annotation)
            toast({
              title: t('toast.ownerChanged', { name: virtualMachineName(target) }),
              description: t('toast.ownerChangedDescription', { owner: label(annotation.ownerUserId) }),
              variant: 'success'
            })
          }
        ),
      release: (target: Target) =>
        run(
          target,
          t('failure.release'),
          () => releaseVirtualMachineAction({ hostId: target.hostId, uuid: target.uuid }),
          annotation => {
            patch(target, annotation)
            toast({
              title: t('toast.released', { name: virtualMachineName(target) }),
              description: t('toast.releasedDescription'),
              variant: 'success'
            })
          }
        )
    }),
    [failure, label, patch, pendingKey, run, t]
  )
}

export type MachineOwnership = ReturnType<typeof useMachineOwnership>
