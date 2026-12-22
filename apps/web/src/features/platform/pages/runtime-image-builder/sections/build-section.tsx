import { useTranslations } from 'next-intl'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { BuildLogs } from '../ui/build-logs'
import { BuildRunPanel } from '../ui/build-run-panel'
import type { UploadProgress } from '../model/dockerfile-context-types'
import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

type BuildSectionProps = {
  activeJob: ContainerImageBuildJob | null
  starting?: boolean
  contextUpload?: UploadProgress | null
  isActiveJobRunning: boolean
  isCancelling: boolean
  isSettingDefault?: boolean
  onCancelBuild: () => void
  onSetAsDefault: () => void
  loading?: boolean
}

export const BuildSection = ({
  activeJob,
  starting = false,
  contextUpload,
  isActiveJobRunning,
  isCancelling,
  isSettingDefault = false,
  onCancelBuild,
  onSetAsDefault,
  loading = false
}: BuildSectionProps) => {
  const t = useTranslations('platformImageBuilder.logs')
  return (
    <>
      <BuildRunPanel
        job={activeJob}
        starting={starting}
        contextUpload={contextUpload}
        running={isActiveJobRunning}
        cancelling={isCancelling}
        settingDefault={isSettingDefault}
        onCancel={onCancelBuild}
        onSetAsDefault={onSetAsDefault}
        createAppHref={withQuery(pagePath('/machines/new/android'), { image: activeJob?.targetImage })}
        loading={loading}
      />
      {activeJob && !starting ? (
        <PlatformResourceSection
          surface='plain'
          title={t('title')}
        >
          <BuildLogs
            job={activeJob}
            running={isActiveJobRunning}
          />
        </PlatformResourceSection>
      ) : null}
    </>
  )
}
