import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplicationLifecycleStage } from '@/shared/contracts/application'

type ProvisioningStepState = 'done' | 'current' | 'pending'

/** `label` names the step in a list; `activeLabel` says what is happening while it is the current one. */
export type ProvisioningStep = { id: string; label: string; activeLabel: string; state: ProvisioningStepState }

const stepDefinitions: {
  id: string
  label: string
  activeLabel: string
  stages: AndroidApplicationLifecycleStage[]
  apkOnly?: true
}[] = [
  {
    id: 'image',
    label: 'Prepare the Android image',
    activeLabel: 'Preparing the Android image',
    stages: ['queued', 'image_checking', 'image_pulling']
  },
  {
    id: 'resources',
    label: 'Create storage and network',
    activeLabel: 'Creating storage and network',
    stages: ['volume_creating', 'network_creating', 'orchestrator_network_connecting']
  },
  {
    id: 'container',
    label: 'Start the container',
    activeLabel: 'Starting the container',
    stages: ['container_creating', 'container_starting']
  },
  { id: 'boot', label: 'Boot Android', activeLabel: 'Booting Android', stages: ['android_booting'] },
  {
    id: 'apk',
    label: 'Install the APK',
    activeLabel: 'Installing the APK',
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
    return { id: step.id, label: step.label, activeLabel: step.activeLabel, state }
  })
}
