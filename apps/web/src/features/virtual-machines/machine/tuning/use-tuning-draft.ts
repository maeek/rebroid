'use client'

import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { updateVirtualMachineTuningAction } from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { machineDefinitionQueryKey } from '../devices/use-machine-definition'
import {
  changeOf,
  changeSize,
  clearedCount,
  draftOf,
  sideOf,
  tuningProblems,
  tuningScopeOf,
  type TuningDraft
} from './tuning-model'
import { machineTuningQueryKey, useMachineTuning } from './use-machine-tuning'

/**
 * The hardware editor's tuning draft: what the machine has, what the editor changed and the change that turns one
 * into the other. It lives above the editor, which remounts after each save of the definition, so tuning applied
 * after a definition change still has its draft.
 */
export const useTuningDraft = (hostId: string, uuid: string, enabled: boolean) => {
  const t = useTranslations('virtualMachines.machine.tuning')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const query = useMachineTuning(hostId, uuid, enabled)
  const tuning = query.data
  const scope = tuning ? tuningScopeOf(tuning) : 'config'
  const saved = useMemo(() => (tuning ? draftOf(tuning, sideOf(scope, tuning)) : null), [tuning, scope])
  // Edits belong to the read they were made on; a new read starts clean.
  const [edited, setEdited] = useState<{ base: TuningDraft; draft: TuningDraft } | null>(null)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const draft = edited && edited.base === saved ? edited.draft : saved
  const change = tuning && saved && draft ? changeOf(tuning, saved, draft, scope) : null
  const problems = saved && draft ? tuningProblems(saved, draft) : {}
  const invalid = Object.keys(problems).length > 0
  const count = change && draft ? changeSize(change) + clearedCount(draft, problems) : 0

  const update = (next: (draft: TuningDraft) => TuningDraft) => {
    if (!saved) return
    setEdited(current => ({ base: saved, draft: next(current && current.base === saved ? current.draft : saved) }))
    setErrors({})
  }

  const reset = () => {
    setEdited(null)
    setErrors({})
  }

  /** Applies the change. On a refusal the draft stays, so the parts that did apply are sent again harmlessly. */
  const apply = async (): Promise<boolean> => {
    if (!change || count === 0) return true
    if (invalid) return false
    try {
      const result = await updateVirtualMachineTuningAction({ hostId, uuid, change })
      if (!result.ok) {
        setErrors(result.error.fieldErrors ?? {})
        failureText.toast(t('failed'), new ActionResultError(result.error))
        return false
      }
      queryClient.setQueryData(machineTuningQueryKey(hostId, uuid), result.data.tuning)
      setEdited(null)
      // Tuning for the next start rewrites the stored definition, so the editor reads it again.
      if (scope !== 'live') await queryClient.invalidateQueries({ queryKey: machineDefinitionQueryKey(hostId, uuid) })
      return true
    } catch (error) {
      failureText.toast(t('failed'), error)
      return false
    }
  }

  /**
   * The refusals of one part of the change, such as `scheduler` or `interfaces`. The orchestrator names the part, the
   * action's own check names it below `change`.
   */
  const errorsFor = (...parts: string[]) =>
    Object.entries(errors).flatMap(([key, codes]) => {
      const field = key.replace(/^change\./, '')
      return parts.some(part => field === part || field.startsWith(`${part}.`)) ? codes : []
    })

  return {
    query,
    tuning,
    saved,
    draft,
    live: tuning?.running ?? false,
    count,
    problems,
    /** Whether a value was entered that cannot be applied. Its field says why. */
    invalid,
    update,
    reset,
    apply,
    errorsFor,
    refresh: () => queryClient.invalidateQueries({ queryKey: machineTuningQueryKey(hostId, uuid) })
  }
}

export type TuningEditor = ReturnType<typeof useTuningDraft>
