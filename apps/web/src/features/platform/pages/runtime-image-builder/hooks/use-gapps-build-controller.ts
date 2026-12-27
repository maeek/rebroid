import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { buildTargetImageError } from '../model/build-validation'
import { useActiveImageBuild } from './use-active-image-build'
import { useBuildIssueText } from './use-build-issue-text'
import type {
  ContainerImageBuildJob,
  GappsBuildPresetsResponse,
  SupportedGappsAndroidVersion
} from '@/shared/contracts/platform'

interface GappsBuildControllerInput {
  presetResponse: GappsBuildPresetsResponse
  initialJob: ContainerImageBuildJob | null
  uploadedApkId?: string
}

export const useGappsBuildController = ({ presetResponse, initialJob, uploadedApkId }: GappsBuildControllerInput) => {
  const t = useTranslations('platformImageBuilder.toasts')
  const issueText = useBuildIssueText()
  const [selection, setSelection] = useState<{ version: SupportedGappsAndroidVersion; targetImage?: string }>({
    version: presetResponse.presets[0]?.androidVersion ?? '16'
  })
  const preset =
    presetResponse.presets.find(item => item.androidVersion === selection.version) ?? presetResponse.presets.at(0)
  const androidVersion = preset?.androidVersion ?? selection.version
  const editedTarget = androidVersion === selection.version ? selection.targetImage : undefined
  const targetImage = editedTarget ?? preset?.defaultTargetImage ?? ''
  const {
    activeJob,
    isIdle,
    isRunning,
    isStarting,
    isCancelling,
    startBuild: startActiveBuild,
    cancelBuild,
    isSettingDefault,
    setAsDefault
  } = useActiveImageBuild(initialJob)
  const { run, pending: isClearing } = useAction()
  const targetImageIssue = buildTargetImageError(targetImage)
  const targetImageError = targetImageIssue ? issueText(targetImageIssue) : undefined

  const startBuild = async () => {
    if (isClearing || !presetResponse.resources.canBuild || !preset || targetImageError) return
    await startActiveBuild(
      () => sendBff<ContainerImageBuildJob>('/api/bff/platform/image-builds/gapps', { androidVersion, targetImage }),
      t('gappsQueued')
    )
  }

  const clearCache = async () => {
    if (!isIdle() || !preset) return
    await run(
      async () => {
        await sendBff<unknown>('/api/bff/platform/image-builds/gapps/cache', { androidVersion }, 'DELETE')
        toast({ title: t('cacheCleared', { version: androidVersion }), variant: 'success' })
      },
      { failed: t('cacheClearFailed') }
    )
  }

  return {
    activeJob,
    androidVersion,
    presets: presetResponse.presets,
    createAppHref: withQuery(pagePath('/machines/new/android'), {
      image: activeJob?.targetImage ?? targetImage,
      apk: uploadedApkId
    }),
    isClearing,
    isCancelling,
    isRunning,
    isStarting,
    isSettingDefault,
    preset,
    targetImage,
    targetImageError,
    cancelBuild,
    clearCache,
    selectVersion: (version: SupportedGappsAndroidVersion) => setSelection({ version }),
    setAsDefault,
    setTargetImage: (value: string) => setSelection({ version: androidVersion, targetImage: value }),
    startBuild
  }
}

export type GappsBuildController = ReturnType<typeof useGappsBuildController>
