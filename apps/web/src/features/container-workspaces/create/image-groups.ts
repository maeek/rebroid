import {
  workspaceImageCategories,
  type WorkspaceImageCategory
} from '@rebroid/core/contracts/container-workspace-values'
import type { ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

/** `other` holds the images of a category that a newer orchestrator added. */
export type ImageGroupId = WorkspaceImageCategory | 'other'

const isKnownCategory = (category: string): category is WorkspaceImageCategory =>
  (workspaceImageCategories as readonly string[]).includes(category)

/** The images that contain every word of the search in their name, group or description, by group. Empty groups are left out. */
export const groupImages = (
  images: readonly ContainerWorkspaceCatalogImage[],
  search: string,
  textOf: (image: ContainerWorkspaceCatalogImage, group: ImageGroupId) => string
) => {
  const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const groups = new Map<ImageGroupId, ContainerWorkspaceCatalogImage[]>()
  for (const image of images) {
    const id = isKnownCategory(image.category) ? image.category : 'other'
    const text = textOf(image, id).toLocaleLowerCase()
    if (!words.every(word => text.includes(word))) continue
    groups.set(id, [...(groups.get(id) ?? []), image])
  }
  return ([...workspaceImageCategories, 'other'] as const).flatMap(id => {
    const found = groups.get(id)
    return found ? [{ id, images: found }] : []
  })
}
