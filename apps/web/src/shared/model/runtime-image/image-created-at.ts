import type { PlatformImage } from '@/shared/contracts/platform'

/** Builds that must come out the same every time date an image to the start of 1970 or of 1980. */
const firstRealDate = Date.UTC(1980, 0, 2)

/** When the image was built, or null when it does not say. */
export const imageCreatedAt = ({ createdAt }: Pick<PlatformImage, 'createdAt'>): string | null =>
  Date.parse(createdAt) >= firstRealDate ? createdAt : null
