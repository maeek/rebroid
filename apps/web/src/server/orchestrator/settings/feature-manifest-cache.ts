import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

/** How long one manifest answers for every request, so polls and page reads do not each ask the orchestrator. */
const manifestTtlMs = 1_500

type CachedManifest = { manifest: Promise<FeatureFlagManifest>; expiresAt: number }

// Route handlers and Server Actions can load separate copies of this module, so the manifest lives on globalThis.
const runtime = globalThis as typeof globalThis & { rebroidFeatureManifest?: CachedManifest }

/** Forgets the manifest. A read already on its way is no longer shared with later callers. */
export const clearFeatureManifest = () => {
  runtime.rebroidFeatureManifest = undefined
}

/** The current manifest, read once for all callers at the same time. A failed read is not kept. */
export const readFeatureManifest = (load: () => Promise<FeatureFlagManifest>): Promise<FeatureFlagManifest> => {
  const cached = runtime.rebroidFeatureManifest
  if (cached && cached.expiresAt > Date.now()) return cached.manifest

  const entry: CachedManifest = { manifest: load(), expiresAt: Infinity }
  runtime.rebroidFeatureManifest = entry
  entry.manifest.then(
    () => {
      entry.expiresAt = Date.now() + manifestTtlMs
    },
    () => {
      if (runtime.rebroidFeatureManifest === entry) clearFeatureManifest()
    }
  )
  return entry.manifest
}
