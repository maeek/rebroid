'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { getBff } from '@/lib/http/bff'
import { offerWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { containerWorkspacesBffPath, workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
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

/** Offers a template or stops offering it. One at a time. */
export const useOfferSwitch = () => {
  const t = useTranslations('workspaceTemplates')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [savedId, setSavedId] = useState<string | null>(null)
  const feedback = useSaveFeedback(savedId)

  const offer = async ({ id, name }: WorkspaceTemplate, enabled: boolean) => {
    if (pendingId !== null) return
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

  return { offer, pendingId, savedId: feedback.saved ? savedId : null }
}
