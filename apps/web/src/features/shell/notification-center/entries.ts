import type { Job } from '@/shared/contracts/jobs'
import type { InboxNotification, NotificationTone } from '@/shared/model/notifications/notification-inbox'

/** A line of the notification center: something this browser was told, or something Rebroid did in the background. */
export type CenterEntry =
  | { type: 'notice'; id: string; at: number; tone: NotificationTone; unread: boolean; notice: InboxNotification }
  | { type: 'job'; id: string; at: number; tone: NotificationTone; unread: boolean; job: Job }

const jobTones: Partial<Record<Job['state'], NotificationTone>> = {
  succeeded: 'success',
  partly: 'warning',
  failed: 'danger'
}

export const jobTone = (job: Job): NotificationTone => jobTones[job.state] ?? 'neutral'

/** Tones that ask for a look, against those that only report. */
export const isProblem = (tone: NotificationTone) => tone === 'warning' || tone === 'danger'

/** Only a job that did not go well counts as news. The others are in the list for whoever looks. */
const isUnseen = (job: Job, seenAt: number | null) =>
  seenAt !== null && job.endedAt !== null && isProblem(jobTone(job)) && Date.parse(job.endedAt) > seenAt

const noticeEntry = (notice: InboxNotification): CenterEntry => ({
  type: 'notice',
  id: notice.id,
  at: notice.createdAt,
  tone: notice.tone,
  unread: !notice.read,
  notice
})

export const jobEntry = (job: Job, seenAt: number | null): CenterEntry => ({
  type: 'job',
  id: job.id,
  at: Date.parse(job.endedAt ?? job.startedAt),
  tone: jobTone(job),
  unread: isUnseen(job, seenAt),
  job
})

/** Notices and ended jobs in one list, the newest first. */
export const endedEntries = (
  notices: readonly InboxNotification[],
  jobs: readonly Job[],
  seenAt: number | null
): CenterEntry[] =>
  [...notices.map(noticeEntry), ...jobs.map(job => jobEntry(job, seenAt))].sort((left, right) => right.at - left.at)

type DayGroup = 'Today' | 'Yesterday' | 'Earlier'

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

const dayGroupOf = (at: number, now: number): DayGroup => {
  const today = startOfDay(now)
  if (at >= today) return 'Today'
  // One millisecond before midnight is still yesterday, whatever length daylight saving gives that day.
  if (at >= startOfDay(today - 1)) return 'Yesterday'
  return 'Earlier'
}

/** Newest-first entries split into day groups; one unlabelled group until the browser clock is known. */
export const groupByDay = <Entry extends { at: number }>(entries: readonly Entry[], now: number | null) => {
  const groups: { label: DayGroup | null; entries: Entry[] }[] = []
  for (const entry of entries) {
    const label = now === null ? null : dayGroupOf(entry.at, now)
    const current = groups.at(-1)
    if (current && current.label === label) current.entries.push(entry)
    else groups.push({ label, entries: [entry] })
  }
  return groups
}
