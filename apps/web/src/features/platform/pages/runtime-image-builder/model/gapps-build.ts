import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

// Jobs saved before workflow snapshots always used this step order.
export const legacyGappsSteps: NonNullable<ContainerImageBuildJob['workflow']>['steps'] = [
  { id: 'queued', label: 'Queued' },
  { id: 'pulling_base', label: 'Pull ReDroid base' },
  { id: 'resolving_sources', label: 'Resolve source revision' },
  { id: 'building_gapps', label: 'Build MindTheGapps package', cacheable: true },
  { id: 'validating_payload', label: 'Validate Google packages' },
  { id: 'building_image', label: 'Patch image' },
  { id: 'validating_image', label: 'Validate image metadata' },
  { id: 'complete', label: 'Complete' }
]

export const bytesToGb = (value: number) => `${(value / 1024 ** 3).toFixed(1)} GB`
