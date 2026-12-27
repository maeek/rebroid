import type { PlatformImage } from '@/shared/contracts/platform'

export const imageDisplayName = (image: PlatformImage) => image.repoTags[0] ?? image.repoDigests[0] ?? image.shortId

/** The name, an `@` after it, and the digest. */
const digest = /^(.*?)(@?)sha256:([0-9a-f]{64})$/i

/**
 * An image reference that a person can read at a glance: a tag says enough without the digest it is pinned to, and a
 * digest alone keeps the twelve characters that Docker shows of an ID.
 */
export const shortImageReference = (reference: string) => {
  const parts = digest.exec(reference)
  if (!parts) return reference
  const [, name, at, hex] = parts
  const tagged = name.slice(name.lastIndexOf('/') + 1).includes(':')
  return tagged ? name : `${name}${at}sha256:${hex.slice(0, 12)}`
}
