import { countLabel } from '@/lib/plural'
import type { PlatformInventoryImage } from '@/shared/contracts/platform'

type ImageUsageSource = Pick<PlatformInventoryImage, 'containers' | 'applications'>

/**
 * Whether anything still needs the image. A device keeps its configured image after its container is removed
 * and creates a new container from it on the next start, so such an image is in use without a container.
 * Docker reports a negative container count when it did not count them.
 */
export const imageUsage = (image: ImageUsageSource): 'in-use' | 'unused' | 'unknown' => {
  if (image.containers > 0 || image.applications.length > 0) return 'in-use'
  return image.containers === 0 ? 'unused' : 'unknown'
}

/** One line for what uses the image: devices first, then containers. */
export const imageUsageSummary = (image: ImageUsageSource) => {
  const usage = imageUsage(image)
  if (usage === 'unused') return 'Not in use'
  const parts: string[] = []
  if (image.applications.length) parts.push(countLabel(image.applications.length, 'device'))
  if (image.containers > 0) parts.push(countLabel(image.containers, 'container'))
  if (image.containers < 0) parts.push('containers unknown')
  return parts.join(' · ')
}
