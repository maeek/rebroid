import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'

const provisioningLabels: Partial<Record<AndroidApplicationLifecycleStage, string>> = {
  queued: 'Queued',
  image_checking: 'Checking image',
  image_pulling: 'Pulling image',
  volume_creating: 'Creating storage',
  network_creating: 'Creating network',
  orchestrator_network_connecting: 'Connecting network',
  container_creating: 'Creating container',
  container_starting: 'Starting container',
  android_booting: 'Booting Android',
  apk_installing: 'Installing APK'
}

/**
 * The stable id of the state an app shows: `error`, `stopping`, a provisioning stage such as `android_booting`,
 * `provisioning`, or the status itself. The UI translates it as `applications.state.app.<id>`.
 */
export const getAppStatusKey = (status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage): string => {
  if (status === 'error') return 'error'
  if (stage === 'stopping') return 'stopping'
  if (status === 'provisioning') return stage in provisioningLabels ? stage : 'provisioning'
  return status
}

/** The English label for an app's state, used where no translation exists (and on the server). */
export const getAppStatusLabel = (status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage) => {
  if (status === 'error') return 'Error'
  if (stage === 'stopping') return 'Stopping'
  if (status === 'provisioning') return provisioningLabels[stage] ?? 'Provisioning'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

/** The tone for an app's state. `statusKey` is the id from `getAppStatusKey`. */
export const getAppStatusTone = (status: AndroidApplicationStatus, statusKey?: string | null) => {
  if (status === 'error') return 'danger'
  if (status === 'provisioning' || status === 'removing' || statusKey === 'stopping') return 'info'
  if (status === 'running') return 'success'
  return 'neutral'
}
