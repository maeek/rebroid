'use client'

import { appendGappsBuildLog } from '@rebroid/core/android/gapps-build-log'
import { GappsBuilderContent, RuntimeGappsImageBuilderPageLoading } from './gapps-page-client'
import { useGappsBuildController } from './hooks/use-gapps-build-controller'
import { useRuntimeImageBuilderController } from './hooks/use-runtime-image-builder-controller'
import { defaultBuilderValues } from './model/builder-values'
import { CustomBuilderContent, RuntimeImageBuilderPageLoading } from './page-client'
import type {
  ContainerImageBuildContextFile,
  ContainerImageBuildJob,
  GappsBuildPresetsResponse,
  SupportedGappsAndroidVersion
} from '@/shared/contracts/platform'

const previewSources: [SupportedGappsAndroidVersion, string][] = [
  ['16', 'baklava'],
  ['15', 'vic'],
  ['14', 'upsilon'],
  ['13', 'tau']
]

const builderPreviewPresets: GappsBuildPresetsResponse = {
  presets: previewSources.map(([androidVersion, sourceBranch]) => ({
    androidVersion,
    baseImage: `redroid/redroid:${androidVersion}.0.0-latest`,
    sourceBranch,
    sourceRepository: 'https://gitlab.com/MindTheGapps/vendor_gapps.git',
    sourceLink: `https://gitlab.com/MindTheGapps/vendor_gapps/-/tree/${sourceBranch}`,
    defaultTargetImage: `local/redroid-gapps:${androidVersion}`
  })),
  resources: {
    canBuild: true,
    diskAvailableBytes: 40 * 1024 ** 3,
    memoryAvailableBytes: 8 * 1024 ** 3,
    cpuCount: 8,
    diskRequirementMet: true,
    memoryRequirementMet: true,
    cpuRecommendationMet: true,
    messages: ['Disk and memory requirements met.']
  }
}
const previewLog = (status: string, custom: boolean) => {
  const lines =
    Array.from({ length: 450 }, (_, i) => 'Updating files ' + (i + 1) + '/450').join('\n') +
    '\n' +
    'a'.repeat(1200) +
    '\nSigning zip…'
  if (custom) return lines
  let log = appendGappsBuildLog('', 'queued', 'Build queued.', 60000)
  log = appendGappsBuildLog(log, 'pulling_base', 'Pulled ReDroid base.', 60000)
  log = appendGappsBuildLog(log, 'resolving_sources', 'Resolved source revision.', 60000)
  log = appendGappsBuildLog(log, 'building_gapps', lines, 60000)
  return status === 'succeeded' ? appendGappsBuildLog(log, 'complete', 'Build succeeded.', 60000) : log
}
const builderPreviewJob = (status: ContainerImageBuildJob['status'], custom = false): ContainerImageBuildJob => ({
  ...defaultBuilderValues,
  id: 'preview-build',
  buildKind: custom ? 'dockerfile_overlay' : 'redroid_gapps_patch',
  status,
  phase: status === 'succeeded' ? 'complete' : 'building_gapps',
  targetImage: custom ? 'local/redroid-microg:14' : 'local/redroid-gapps:14',
  cacheState: 'built',
  validationResults: {},
  contextFileIdsJson: '[]',
  logTail: previewLog(status, custom),
  imageId: status === 'succeeded' ? 'sha256:preview-image' : null,
  error: status === 'failed' ? 'Image validation failed: required Google packages were not found.' : null,
  createdAt: '2026-11-08T10:00:00Z',
  updatedAt: '2026-11-08T10:03:00Z'
})
const builderPreviewFiles: ContainerImageBuildContextFile[] = [
  'apks/GmsCore.apk',
  'permissions/privapp-permissions-microg.xml'
].map((contextPath, index) => ({
  id: `file-${index}`,
  contextPath,
  originalName: contextPath.split('/').at(-1)!,
  storedPath: '',
  sizeBytes: 1024,
  sha256: 'preview',
  createdAt: '2026-11-08T10:00:00Z'
}))

export const ImageBuilderPreview = ({ mode, state = 'idle' }: { mode: 'gapps' | 'custom'; state?: string }) => {
  let content
  if (state === 'loading')
    content = mode === 'custom' ? <RuntimeImageBuilderPageLoading /> : <RuntimeGappsImageBuilderPageLoading />
  else content = mode === 'custom' ? <CustomPreview state={state} /> : <GappsPreview state={state} />
  return <div data-builder-page>{content}</div>
}

const GappsPreview = ({ state }: { state: string }) => {
  const status = state === 'running' || state === 'failed' || state === 'succeeded' ? state : null
  const presets =
    state === 'blocked'
      ? {
          ...builderPreviewPresets,
          resources: {
            ...builderPreviewPresets.resources,
            canBuild: false,
            memoryRequirementMet: false,
            memoryAvailableBytes: 512 * 1024 ** 2,
            messages: ['At least 3 GB of available Docker memory is required.']
          }
        }
      : builderPreviewPresets
  const controller = useGappsBuildController({ presetResponse: presets, initialJob: null })
  const job = status ? builderPreviewJob(status) : null
  return (
    <GappsBuilderContent
      resources={presets.resources}
      controller={{
        ...controller,
        activeJob: job,
        isRunning: status === 'running',
        currentPhaseIndex: status === 'succeeded' ? 7 : 3
      }}
    />
  )
}
const CustomPreview = ({ state }: { state: string }) => {
  const builder = useRuntimeImageBuilderController({
    contextFiles: state === 'missing' ? [] : builderPreviewFiles,
    images: [],
    initialJob: null,
    recipes: []
  })
  const status = state === 'running' || state === 'failed' || state === 'succeeded' ? state : null
  const job = status ? builderPreviewJob(status, true) : null
  return (
    <CustomBuilderContent
      builder={{
        ...builder,
        isActiveJobRunning: status === 'running',
        canStart: builder.canStart && status !== 'running',
        buildSectionProps: { ...builder.buildSectionProps, activeJob: job, isActiveJobRunning: status === 'running' }
      }}
    />
  )
}
