import { AppActivityLoading } from '@/features/settings/activity/activity-page-skeleton'
import { MachineSectionLoading } from '@/features/virtual-machines/machine/machine-page-client'

export default function Loading() {
  return <MachineSectionLoading activity={<AppActivityLoading />} />
}
