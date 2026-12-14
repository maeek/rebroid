import { legacyGappsSteps } from './model/gapps-build'
import type { GappsBuildPresetsResponse, SupportedGappsAndroidVersion } from '@/shared/contracts/platform'

const sources: [SupportedGappsAndroidVersion, string][] = [
  ['16', 'dev/baklava'],
  ['15', 'vic'],
  ['14', 'upsilon'],
  ['13', 'tau']
]

export const previewPresets: GappsBuildPresetsResponse['presets'] = sources.map(([androidVersion, sourceBranch]) => {
  const pinned = androidVersion === '16'
  const project = pinned ? 'android-generic' : 'MindTheGapps'
  const sourceLink = `https://gitlab.com/${project}/vendor_gapps/-/tree/${sourceBranch}`
  return {
    androidVersion,
    baseImage: `redroid/redroid:${androidVersion}.0.0-latest`,
    defaultTargetImage: `local/redroid-gapps:${androidVersion}`,
    sourceBranch,
    sourceRepository: `https://gitlab.com/${project}/vendor_gapps.git`,
    sourceLink,
    workflow: {
      builderId: project,
      sourceName: pinned ? 'Android-Generic' : 'MindTheGapps',
      sourceLink,
      components: pinned ? 'Play services 25.08.34 · Play Store 45.3.21 · Framework 16' : undefined,
      steps: pinned
        ? [
            { id: 'queued', label: 'Queued' },
            { id: 'assembling_package', label: 'Assemble pinned x86-64 packages', cacheable: true },
            { id: 'verifying_package', label: 'Verify package SHA-256' },
            { id: 'validating_payload', label: 'Validate Google packages' },
            { id: 'pulling_base', label: 'Pull ReDroid base' },
            { id: 'building_image', label: 'Patch image' },
            { id: 'validating_image', label: 'Validate image metadata' },
            { id: 'complete', label: 'Complete' }
          ]
        : legacyGappsSteps
    }
  }
})
