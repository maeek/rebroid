'use client'

import { useHostCount } from '@/shared/model/hosts/host-colors-context'
import { markNotificationsRead, useNotificationInbox } from '@/shared/model/notifications/notification-inbox'
import { endedEntries, jobEntry } from './entries'
import { useEarlierJobs, useJobs, useJobsSeen } from './use-jobs'

/** How much is new and how much runs, for the bell. */
export const useNotificationCounts = (withJobs: boolean) => {
  const inbox = useNotificationInbox()
  const { data } = useJobs(withJobs)
  const { seenAt, markSeen } = useJobsSeen(withJobs)
  const unseenJobs = (data?.ended ?? []).filter(job => jobEntry(job, seenAt).unread).length
  return {
    unread: inbox.unread + unseenJobs,
    running: data?.running.length ?? 0,
    markAllRead: () => {
      markNotificationsRead()
      markSeen()
    }
  }
}

/** Everything the list shows: what runs first, then notices and ended jobs by time. */
export const useCenterEntries = (withJobs: boolean) => {
  const { items } = useNotificationInbox()
  const jobs = useJobs(withJobs)
  const { seenAt } = useJobsSeen(withJobs)
  const earlier = useEarlierJobs(jobs.data)
  const severalAgents = useHostCount() > 1
  return {
    running: (jobs.data?.running ?? []).map(job => jobEntry(job, seenAt)),
    ended: endedEntries(items, earlier.jobs, seenAt),
    hasNotices: items.length > 0,
    severalAgents,
    waiting: jobs.isLoading,
    failed: jobs.isError && !jobs.data,
    retry: () => void jobs.refetch(),
    earlier
  }
}
