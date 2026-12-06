import { outboundAccessLabel, outboundEnforcement } from '@/shared/model/network/outbound-policy'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { SortingState } from '@tanstack/react-table'

const defaultSorting: SortingState = [{ id: 'name', desc: false }]
const visibleFirewallCidrCount = 3

export const firewallPolicyEnforcement = (application: FirewallPolicyApplication) =>
  outboundEnforcement(application.status.currentStatus, application.network.policy)

const compareFirewallApplications = (
  left: FirewallPolicyApplication,
  right: FirewallPolicyApplication,
  sorting: SortingState[number]
) => {
  if (sorting.id === 'name') return left.name.localeCompare(right.name)
  if (sorting.id === 'runtime') return left.status.currentStatus.localeCompare(right.status.currentStatus)
  if (sorting.id === 'enforcement') {
    return firewallPolicyEnforcement(left).label.localeCompare(firewallPolicyEnforcement(right).label)
  }
  if (sorting.id === 'access') return firewallAccessLabel(left).localeCompare(firewallAccessLabel(right))

  return 0
}

export const sortFirewallApplications = (applications: FirewallPolicyApplication[], sorting: SortingState) => {
  const activeSorting = sorting.length > 0 ? sorting : defaultSorting

  return [...applications].sort((left, right) => {
    for (const item of activeSorting) {
      const result = compareFirewallApplications(left, right, item)
      if (result !== 0) return result * (item.desc ? -1 : 1)
    }

    return left.id.localeCompare(right.id)
  })
}

export const firewallSearchText = (application: FirewallPolicyApplication) =>
  [
    application.id,
    application.name,
    application.status.currentStatus,
    firewallAccessLabel(application),
    firewallPolicyEnforcement(application).label,
    ...application.network.policy.allowCidrs,
    application.ownerUsername
  ]
    .filter(Boolean)
    .join(' ')

export const filterFirewallApplications = (applications: FirewallPolicyApplication[], search: string) => {
  const query = search.trim().toLowerCase()
  if (!query) return applications

  return applications.filter(application => firewallSearchText(application).toLowerCase().includes(query))
}

export const selectedFirewallApplicationsFromIds = (
  applications: FirewallPolicyApplication[],
  selectedIds: Set<string>
) => applications.filter(application => selectedIds.has(application.id))

export const mergeFirewallApplications = (
  applications: FirewallPolicyApplication[],
  updatedApplications: FirewallPolicyApplication[]
) => {
  const updatedById = new Map(updatedApplications.map(application => [application.id, application]))

  return applications.map(application => updatedById.get(application.id) ?? application)
}

export const firewallAllowlistDisplay = (cidrs: string[]) => ({
  empty: cidrs.length === 0,
  visibleCidrs: cidrs.slice(0, visibleFirewallCidrCount),
  hiddenCidrs: cidrs.slice(visibleFirewallCidrCount)
})

export const firewallAccessLabel = (application: FirewallPolicyApplication) =>
  outboundAccessLabel(application.network.policy.enabled)
