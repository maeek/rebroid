import {
  workspaceImageCategories,
  type WorkspaceImageCategory
} from '@rebroid/core/contracts/container-workspace-values'
import type { ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

/** `other` holds the images of a category that a newer orchestrator added. */
export type ImageGroupId = WorkspaceImageCategory | 'other'

const isKnownCategory = (category: string): category is WorkspaceImageCategory =>
  (workspaceImageCategories as readonly string[]).includes(category)

/** Whether a text contains every word of a search. An empty search matches everything. */
export const containsWords = (text: string, search: string) => {
  const searched = text.toLocaleLowerCase()
  return search
    .toLocaleLowerCase()
    .split(/\s+/)
    .every(word => searched.includes(word))
}

/** The group of an image in the console. */
export const imageGroup = (category: string | null): ImageGroupId =>
  category !== null && isKnownCategory(category) ? category : 'other'

/** The images that contain every word of the search in their name, group or description, by group. Empty groups are left out. */
export const groupImages = (
  images: readonly ContainerWorkspaceCatalogImage[],
  search: string,
  textOf: (image: ContainerWorkspaceCatalogImage, group: ImageGroupId) => string
) => {
  const groups = new Map<ImageGroupId, ContainerWorkspaceCatalogImage[]>()
  for (const image of images) {
    const id = imageGroup(image.category)
    if (!containsWords(textOf(image, id), search)) continue
    groups.set(id, [...(groups.get(id) ?? []), image])
  }
  return ([...workspaceImageCategories, 'other'] as const).flatMap(id => {
    const found = groups.get(id)
    return found ? [{ id, images: found }] : []
  })
}
