import { readPlatformVolumeDetails } from '@/server/orchestrator/platform/volume-reads'

export const loadRuntimeVolumeDetailPageData = (name: string) => readPlatformVolumeDetails(name)
