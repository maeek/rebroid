import type { Job } from '@/shared/contracts/jobs'

export const job = (patch: Partial<Job> = {}): Job => ({
  id: 'job',
  kind: 'check_image_updates',
  state: 'succeeded',
  subject: null,
  hostId: 'local',
  hostName: 'home',
  taskName: null,
  startedBy: null,
  done: null,
  total: null,
  latest: null,
  facts: {},
  error: null,
  startedAt: '2026-12-29T10:00:00.000Z',
  endedAt: '2026-12-29T10:01:00.000Z',
  ...patch
})
