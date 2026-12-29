'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { mergeAppConfiguration } from '@/features/applications/manage/use-app-manage-draft'
import { updateApplicationAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { useApplicationViewerApp } from './application-viewer-context'

/** Renames the open device from its heading. Its settings keep what was typed there and not saved yet. */
export const useRenameApp = () => {
  const { app, setApp } = useApplicationViewerApp()
  const router = useRouter()
  return useCallback(
    async (name: string) => {
      const saved = mapAndroidApplicationToAppDefinition(
        unwrapActionResult(await updateApplicationAction(app.id, { name }))
      )
      setApp(current => current && mergeAppConfiguration(saved, current))
      notifyRecentAppsUpdated()
      router.refresh()
    },
    [app.id, router, setApp]
  )
}
