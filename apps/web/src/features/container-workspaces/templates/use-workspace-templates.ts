'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { useStreamedQuery } from '@/hooks/use-streamed-query'
import { getBff } from '@/lib/http/bff'
import {
  offerWorkspaceTemplateAction,
  offerWorkspaceTemplatesAction
} from '@/server/orchestrator/container-workspaces/template-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { containerWorkspacesBffPath, workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import type { WorkspaceTemplate, WorkspaceTemplates } from '@/shared/contracts/container-workspaces'
import type { PageRead, Streamed } from '@/shared/model/streamed'

const readTemplates = ({ signal }: { signal?: AbortSignal }) =>
  getBff<WorkspaceTemplates>(`${containerWorkspacesBffPath}/templates`, signal)

export type WorkspaceTemplatesRead = Streamed<PageRead<WorkspaceTemplates>>

/** The templates the account may use, or every one for an administrator. Undefined while this browser knows none. */
export const useWorkspaceTemplates = (source: WorkspaceTemplatesRead | undefined) => {
  const { data, ...read } = useStreamedQuery(source, {
    queryKey: workspaceTemplatesQueryKey,
    queryFn: readTemplates,
    ...useLiveQueryOptions(['container-workspaces'], 30_000)
  })
  return { templates: data?.templates, ...read }
}

/** Offers templates or stops offering them. One change at a time. */
export const useOfferSwitch = () => {
  const t = useTranslations('workspaceTemplates')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const { pendingId, savedId, save } = useImmediateSave()
  const [bulkRunning, setBulkRunning] = useState(false)

  const offer = async ({ id, name }: WorkspaceTemplate, enabled: boolean) => {
    if (bulkRunning) return
    try {
      await save(id, async () => {
        try {
          unwrapActionResult(await offerWorkspaceTemplateAction({ id, enabled }))
        } finally {
          // After a refusal too: the template may be gone.
          await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
        }
      })
    } catch (error) {
      failureText.toast(t('offerFailed', { name }), error)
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

  return { offer, offerAll, bulkRunning, pendingId, savedId }
}
