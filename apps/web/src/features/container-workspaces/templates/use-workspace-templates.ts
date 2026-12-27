'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { getBff } from '@/lib/http/bff'
import {
  offerWorkspaceTemplateAction,
  offerWorkspaceTemplatesAction
} from '@/server/orchestrator/container-workspaces/template-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { containerWorkspacesBffPath, workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import type { WorkspaceTemplate, WorkspaceTemplates } from '@/shared/contracts/container-workspaces'

const readTemplates = ({ signal }: { signal?: AbortSignal }) =>
  getBff<WorkspaceTemplates>(`${containerWorkspacesBffPath}/templates`, signal)

export const useWorkspaceTemplates = (initial: WorkspaceTemplates) =>
  useQuery({
    queryKey: workspaceTemplatesQueryKey,
    queryFn: readTemplates,
    initialData: initial,
    ...useLiveQueryOptions(['container-workspaces'], 30_000)
  }).data.templates

/** Offers templates or stops offering them. One change at a time. */
export const useOfferSwitch = () => {
  const t = useTranslations('workspaceTemplates')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [savedId, setSavedId] = useState<string | null>(null)
  const [bulkRunning, setBulkRunning] = useState(false)
  const feedback = useSaveFeedback(savedId)

  const offer = async ({ id, name }: WorkspaceTemplate, enabled: boolean) => {
    if (pendingId !== null || bulkRunning) return
    setPendingId(id)
    try {
      const result = await offerWorkspaceTemplateAction(id, enabled)
      if (!result.ok) throw new ActionResultError(result.error)
      setSavedId(id)
      feedback.confirmSaved(id)
    } catch (error) {
      failureText.toast(t('offerFailed', { name }), error)
    } finally {
      // After a refusal too: the template may be gone.
      await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
      setPendingId(null)
    }
  }

  /** Returns the ids that were changed. */
  const offerAll = async (templates: readonly WorkspaceTemplate[], enabled: boolean): Promise<ReadonlySet<string>> => {
    if (pendingId !== null || bulkRunning || templates.length === 0) return new Set()
    setBulkRunning(true)
    try {
      const { succeededIds } = await runBulkAction(
        failureText,
        templates,
        part =>
          offerWorkspaceTemplatesAction(
            part.map(({ id }) => id),
            enabled
          ),
        {
          successTitle: t(enabled ? 'bulk.offered' : 'bulk.withdrawn', { count: templates.length }),
          failureTitle: t('bulk.offerFailed', { count: templates.length })
        }
      )
      return succeededIds
    } finally {
      await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
      setBulkRunning(false)
    }
  }

  return { offer, offerAll, bulkRunning, pendingId, savedId: feedback.saved ? savedId : null }
}
