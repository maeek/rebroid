import { editorSectionClassName } from '@/components/ui/surface'
import { BuildRunPanel } from '../ui/build-run-panel'
import { GappsBuildSteps } from './gapps-build-steps'
import type { GappsBuildController } from '../hooks/use-gapps-build-controller'

export const GappsBuildProgress = ({
  controller,
  loading = false
}: {
  controller: Pick<
    GappsBuildController,
    | 'activeJob'
    | 'isStarting'
    | 'isRunning'
    | 'isCancelling'
    | 'currentPhaseIndex'
    | 'cancelBuild'
    | 'setAsDefault'
    | 'createAppHref'
    | 'isSettingDefault'
  >
  loading?: boolean
}) => {
  const phaseIndex = controller.currentPhaseIndex
  const steps = controller.activeJob ? (
    <GappsBuildSteps
      key={controller.activeJob.id}
      job={controller.activeJob}
      phaseIndex={phaseIndex}
      running={controller.isRunning}
    />
  ) : null
  if (controller.isRunning) {
    return (
      <aside className={editorSectionClassName}>
        <h2 className='sr-only'>Build status</h2>
        {steps}
      </aside>
    )
  }
  return (
    <aside className='grid min-w-0 gap-6'>
      <BuildRunPanel
        job={controller.activeJob}
        starting={controller.isStarting}
        running={controller.isRunning}
        cancelling={controller.isCancelling}
        settingDefault={controller.isSettingDefault}
        onCancel={() => void controller.cancelBuild()}
        onSetAsDefault={() => void controller.setAsDefault()}
        createAppHref={controller.createAppHref}
        loading={loading}
      >
        {steps}
      </BuildRunPanel>
    </aside>
  )
}
