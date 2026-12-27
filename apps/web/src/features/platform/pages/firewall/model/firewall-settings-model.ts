import { outboundAccessLabel, outboundEnforcement } from '@/shared/model/network/outbound-policy'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'

export const firewallPolicyEnforcement = (application: FirewallPolicyApplication) =>
  outboundEnforcement(application.status.currentStatus, application.network.policy)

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

export const firewallAccessLabel = (application: FirewallPolicyApplication) =>
  outboundAccessLabel(application.network.policy)
