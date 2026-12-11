import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import {
  platformGridQueryFromSearchParams,
  type PlatformGridSearchParams
} from '@/shared/model/platform/platform-grid-search'

export const loadRuntimeContainersPageData = async (searchParams: PlatformGridSearchParams) => {
  const gridQuery = platformGridQueryFromSearchParams(searchParams)
  return { gridQuery, containersGrid: await listPlatformContainersGridAction(gridQuery) }
}
