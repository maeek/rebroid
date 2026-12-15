import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

// Jobs saved before workflow snapshots always used this step order. The page words the labels by step id.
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

const legacyGappsStepIds = [
  'queued',
  'pulling_base',
  'resolving_sources',
  'building_gapps',
  'validating_payload',
  'building_image',
  'validating_image',
  'complete'
] as const

export const isLegacyGappsStepId = (id: string): id is (typeof legacyGappsStepIds)[number] =>
  (legacyGappsStepIds as readonly string[]).includes(id)
