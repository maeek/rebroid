import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'

export const appsNeedingAttentionHref = '/devices?status=error'
export const appsInProgressHref = '/devices?status=working'

export const isAppInProgress = (status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage) =>
  status === 'provisioning' || status === 'removing' || stage === 'stopping'
