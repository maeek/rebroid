'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { getAppStatusKey, getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { RecentApp } from '@/shared/contracts/recent-app'

type ExternalState = ExternalDevice['connection']['state']

/**
 * Labels an app state by its stable id (`applications.state.app.<id>`). A state without a translation shows the
 * label the server sent, so a new state is never blank.
 */
function useAppStatusKeyLabel() {
  const t = useTranslations('applications.state.app')
  return useCallback(
    (statusKey: string | null | undefined, fallback: string) => {
      if (!statusKey) return fallback
      const key = statusKey as Parameters<typeof t>[0]
      return t.has(key) ? t(key) : fallback
    },
    [t]
  )
}

/** Labels a managed app's state from its status and lifecycle stage. */
export function useAppStatusLabel() {
  const label = useAppStatusKeyLabel()
  return useCallback(
    (status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage) =>
      label(getAppStatusKey(status, stage), getAppStatusLabel(status, stage)),
    [label]
  )
}

/** Labels an external device's connection state, such as "Awaiting verification". */
export function useExternalDeviceStateLabel() {
  const t = useTranslations('applications.state.external')
  return useCallback((state: ExternalState) => t(state), [t])
}

/**
 * The state shown for a navigation or gallery entry: an external device's connection, a container's
 * condition, else the app's state.
 */
export function useRecentAppStatusLabel() {
  const appLabel = useAppStatusKeyLabel()
  const externalLabel = useExternalDeviceStateLabel()
  const workspaceLabel = useTranslations('containerWorkspaces.state')
  return useCallback(
    (app: Pick<RecentApp, 'status' | 'statusKey' | 'statusLabel' | 'external' | 'workspace'>) => {
      if (app.external) return externalLabel(app.external.state)
      if (app.workspace) return workspaceLabel(app.workspace.condition)
      const fallback = app.statusLabel ?? app.status
      return fallback ? appLabel(app.statusKey, fallback) : undefined
    },
    [appLabel, externalLabel, workspaceLabel]
  )
}
