import { pagePath } from '@/shared/navigation/path'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The image's own page on its host. The id is the image's ID or a tag. */
export const imageHref = ({ hostId, id }: DockerResourceRef) =>
  pagePath('/admin/docker/images/[hostId]/[id]', { hostId, id })

export const imageDeviceHref = (applicationId: string) => pagePath('/machines/android/[slug]', { slug: applicationId })
