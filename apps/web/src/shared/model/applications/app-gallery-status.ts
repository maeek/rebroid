import { pagePath, withQuery } from '@/shared/navigation/path'
import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'

export const appsNeedingAttentionHref = withQuery(pagePath('/machines'), { status: 'error' })
export const appsInProgressHref = withQuery(pagePath('/machines'), { status: 'working' })

export const isAppInProgress = (status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage) =>
  status === 'provisioning' || status === 'removing' || stage === 'stopping'

/** A device can be started once it has stopped or failed. */
export const isAppStartable = (status: string | null | undefined) => status === 'stopped' || status === 'error'

/** A live screen preview needs a running device and permission to capture its screen. */
export const canShowLiveSnapshot = (app: { status?: string | null; canViewSnapshot?: boolean }) =>
  app.status === 'running' && app.canViewSnapshot === true
