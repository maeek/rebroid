import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import {
  listImageBuildContextFilesAction,
  getLatestImageBuildAction,
  listImageBuildRecipesAction,
  listPlatformImagesAction
} from '@/server/orchestrator/platform/image-actions'
import { streamed } from '@/server/streamed'

export const loadRuntimeImageBuilderPageData = async () => {
  await requireFeature('feature.image-builder')
  const [images, recipes, contextFiles, initialJob] = await Promise.all([
    // The container engine answers this one, so the rest of the page does not wait for it.
    streamed(readOrchestratorPage(listPlatformImagesAction)),
    listImageBuildRecipesAction(),
    listImageBuildContextFilesAction(),
    getLatestImageBuildAction('dockerfile_overlay')
  ])

  return {
    contextFiles,
    images,
    initialJob,
    recipes
  }
}
