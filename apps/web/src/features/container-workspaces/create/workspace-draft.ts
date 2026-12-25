import { workspaceSizeRange } from '@rebroid/core/contracts/container-workspace-values'
import type { ContainerWorkspaceCatalog, ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

const mbPerGib = 1024

/** Memory is entered in GiB and sent in MB. */
export const sizeStep = { memoryGib: 0.5, cpus: 0.5 } as const

/** The sizes the form offers: what a request may ask for, up to what one account may use. */
export const sizeLimits = ({ limits }: Pick<ContainerWorkspaceCatalog, 'limits'>) => ({
  memoryGib: { min: workspaceSizeRange.memoryMb.min / mbPerGib, max: limits.maxMemoryMb / mbPerGib },
  cpus: { min: workspaceSizeRange.cpus.min, max: limits.maxCpus }
})
type SizeLimits = ReturnType<typeof sizeLimits>

/** What is typed in the size fields. An untouched one follows the image. */
export type SizeDraft = { memoryGib: string | null; cpus: string | null }

export const sizeText = (
  draft: SizeDraft,
  image: Pick<ContainerWorkspaceCatalogImage, 'defaults'>,
  limits: SizeLimits
) => ({
  memoryGib: draft.memoryGib ?? String(Math.min(image.defaults.memoryMb / mbPerGib, limits.memoryGib.max)),
  cpus: draft.cpus ?? String(Math.min(image.defaults.cpus, limits.cpus.max))
})

/** The number in a field, or null while it is not one that can be sent. */
export const sizeValue = (text: string, { min, max }: { min: number; max: number }) => {
  const value = text.trim() === '' ? Number.NaN : Number(text)
  return value >= min && value <= max ? value : null
}

export const memoryMbOf = (gib: number) => Math.round(gib * mbPerGib)
