import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
import {
  platformGridQueryFromSearchParams,
  type PlatformGridSearchParams
} from '@/shared/model/platform/platform-grid-search'

export const loadRuntimeVolumesPageData = async (searchParams: PlatformGridSearchParams) => {
  const gridQuery = platformGridQueryFromSearchParams(searchParams)
  return { gridQuery, volumesGrid: await readPlatformVolumesGrid(gridQuery) }
}
