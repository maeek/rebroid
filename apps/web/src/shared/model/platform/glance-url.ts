import type { DockerResourceRef } from '@/shared/contracts/platform'

/** Where the browser reads what `platform-glance.ts` describes. */
export const glanceUrl = (kind: 'containers' | 'images' | 'networks' | 'volumes', { hostId, id }: DockerResourceRef) =>
  `/api/bff/platform/${kind}/${encodeURIComponent(id)}?host=${encodeURIComponent(hostId)}`
