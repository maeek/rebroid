import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  discardVirtualMachinePendingChangesAction,
  updateVirtualMachineDefinitionAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { machineInsightsQueryKey } from '../use-machine-insights'
import { machineDefinitionQueryKey } from './use-machine-definition'
import type { DraftErrors } from './definition-draft'
import type { TuningEditor } from '../tuning/use-tuning-draft'
import type {
  VirtualMachineDefinitionChange,
  VirtualMachineDefinitionUpdate
} from '@/shared/contracts/virtual-machines'

/** Saves the draft of the hardware editor, and says what the host refused of it. */
export const useDefinitionWrites = ({
  hostId,
  uuid,
  revision,
  tuning,
  onReload,
  onRefusedField
}: {
  hostId: string
  uuid: string
  revision: string
  tuning: TuningEditor | null
  onReload: () => Promise<unknown>
  /** Shows the place of the first field that the host refused, such as `disk:0/size`. */
  onRefusedField: (field: string) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const { run: runSave, pending: saving } = useAction()
  const { run: runDiscard, pending: discarding } = useAction()
  const { run: runReload, pending: reloading } = useAction()
  const [fieldErrors, setFieldErrors] = useState<DraftErrors>({})
  const [conflict, setConflict] = useState(false)

  /** Handles a failed request: a conflict also offers to reload the definition. */
  const failedWith = (title: string) => (error: unknown) => {
    if (error instanceof ActionResultError && error.failure.code === 'conflict') setConflict(true)
    failureText.toast(title, error)
  }

  /** Keeps the saved definition from a write's result, and says when the write takes effect. */
  const store = ({ appliesAt, ...next }: VirtualMachineDefinitionUpdate) => {
    queryClient.setQueryData(machineDefinitionQueryKey(hostId, uuid), next)
    void queryClient.invalidateQueries({ queryKey: machineInsightsQueryKey(hostId, uuid) })
    return appliesAt
  }

  const showRefusal = (error: unknown) => {
    const refusal = error instanceof ActionResultError ? error.failure : undefined
    if (refusal?.code === 'conflict') {
      setConflict(true)
      return
    }
    if (refusal?.code === 'validation') {
      const refused = refusal.fieldErrors ?? {}
      setFieldErrors(refused)
      const first = Object.keys(refused)[0]
      if (first !== undefined) onRefusedField(first)
      const wholeChange = refused['/']
      if (wholeChange) {
        toast({
          title: t('failed.title'),
          description: wholeChange.map(code => t(`errors.${code}` as never)).join(' '),
          requestId: refusal.requestId,
          variant: 'danger'
        })
        return
      }
    }
    failureText.toast(t('failed.title'), error)
  }

  return {
    saving,
    discarding,
    reloading,
    fieldErrors,
    clearFieldErrors: () => setFieldErrors({}),
    conflict,
    failedWith,
    reload: () =>
      runReload(async () => {
        await onReload()
        setConflict(false)
      }),
    save: (change: VirtualMachineDefinitionChange, onSaved: () => void) =>
      runSave(
        async () => {
          setFieldErrors({})
          setConflict(false)
          const appliesAt = store(
            unwrapActionResult(await updateVirtualMachineDefinitionAction({ hostId, uuid, change }))
          )
          void queryClient.invalidateQueries({ queryKey: ['virtual-machines'], exact: false, refetchType: 'inactive' })
          onSaved()
          // The definition's new revision remounts this editor; tuning kept above it is applied after.
          if (tuning && tuning.count > 0) await tuning.apply()
          if (appliesAt === 'next-start') {
            toast({
              title: t('appliedNextStart.title'),
              description: t('appliedNextStart.description'),
              variant: 'success'
            })
          }
        },
        { failed: showRefusal }
      ),
    /** Applies tuning alone, which needs no review: each change shows where it is made. */
    saveTuning: () =>
      runSave(async () => {
        if (await tuning?.apply()) toast({ title: e('tuningApplied'), variant: 'success' })
      }),
    /** Stores the hardware the machine runs with again, so nothing waits for its next start. */
    discardPending: () =>
      runDiscard(
        async () => {
          const stored = unwrapActionResult(
            await discardVirtualMachinePendingChangesAction({ hostId, uuid, expectedRevision: revision })
          )
          tuning?.reset()
          store(stored)
          void tuning?.refresh()
          toast({ title: t('pending.discarded'), variant: 'success' })
        },
        { failed: failedWith(t('pending.discardFailed')) }
      )
  }
}
