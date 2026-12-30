import { GroupsSettings } from '../../groups-settings'
import { getGroupsListPageData } from './page-data.server'

export default async function GroupsListPageEntry() {
  const { groups, memberCounts } = await getGroupsListPageData()

  return (
    <GroupsSettings
      initialGroups={groups}
      memberCounts={memberCounts}
    />
  )
}
