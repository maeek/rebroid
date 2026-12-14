import { getBff } from '@/lib/http/bff'
import type { PlatformContainerStats } from '@/shared/contracts/platform'

/** Reads a device runtime's live resource usage through a route, so a Live poll never queues behind Server Actions. */
export const readApplicationRuntimeStats = (id: string, signal?: AbortSignal) =>
  getBff<PlatformContainerStats>(`/api/bff/devices/${encodeURIComponent(id)}/runtime/stats`, signal)
