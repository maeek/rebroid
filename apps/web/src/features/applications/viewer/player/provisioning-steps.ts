import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplicationLifecycleStage } from '@/shared/contracts/application'

type ProvisioningStepState = 'done' | 'current' | 'pending'

/** The viewer names a step as `viewer.player.steps.<id>.label` and, while current, `.active`. */
export type ProvisioningStepId = 'image' | 'resources' | 'container' | 'boot' | 'apk'

export type ProvisioningStep = { id: ProvisioningStepId; state: ProvisioningStepState }

const stepDefinitions: {
  id: ProvisioningStepId
  stages: AndroidApplicationLifecycleStage[]
  apkOnly?: true
}[] = [
  {
    id: 'image',
    stages: ['queued', 'image_checking', 'image_pulling']
  },
  {
    id: 'resources',
    stages: ['volume_creating', 'network_creating', 'orchestrator_network_connecting']
  },
  {
    id: 'container',
    stages: ['container_creating', 'container_starting']
  },
  { id: 'boot', stages: ['android_booting'] },
  {
    id: 'apk',
    stages: ['apk_installing'],
    apkOnly: true
  }
]

/** Groups the provisioning lifecycle stages into the few steps a person follows while a device starts. */
export const getProvisioningSteps = (
  app: Pick<AppDefinition, 'status' | 'lifecycleStage' | 'apkOriginalName' | 'uploadedApkId'>
): ProvisioningStep[] | null => {
  if (app.status !== 'provisioning') return null
  const hasApk = Boolean(app.apkOriginalName || app.uploadedApkId)
  const definitions = stepDefinitions.filter(
    step => !step.apkOnly || hasApk || step.stages.includes(app.lifecycleStage)
  )
  const currentIndex = definitions.findIndex(step => step.stages.includes(app.lifecycleStage))
  if (currentIndex < 0) return null
  return definitions.map((step, index) => {
    let state: ProvisioningStepState = 'pending'
    if (index < currentIndex) state = 'done'
    else if (index === currentIndex) state = 'current'
    return { id: step.id, state }
  })
}
