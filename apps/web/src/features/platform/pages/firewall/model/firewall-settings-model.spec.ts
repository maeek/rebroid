import { describe, expect, it } from 'vitest'
import {
  firewallPolicyEnforcement,
  firewallAccessLabel,
  filterFirewallApplications,
  mergeFirewallApplications,
  selectedFirewallApplicationsFromIds
} from './firewall-settings-model'
import type { AndroidApplication } from '@/shared/contracts/application'

const app = (
  id: string,
  overrides: {
    name?: string
    status?: string
    policyStatus?: string
    resultCode?: string
    restricted?: boolean
    allowCidrs?: string[]
  } = {}
): AndroidApplication =>
  ({
    id,
    name: overrides.name ?? id,
    status: {
      currentStatus: overrides.status ?? 'running'
    },
    network: {
      policy: {
        enabled: overrides.restricted ?? false,
        result: overrides.resultCode ? { code: overrides.resultCode, status: overrides.policyStatus } : null,
        allowCidrs: overrides.allowCidrs ?? []
      }
    }
  }) as unknown as AndroidApplication

describe('firewall settings model', () => {
  it('filters applications by identity, owner username, status, policy status, and CIDR', () => {
    const applications = [
      { ...app('alpha', { name: 'Calendar', allowCidrs: ['10.0.0.0/24'] }), ownerUsername: 'alice' },
      app('beta', { status: 'stopped', policyStatus: 'error', resultCode: 'apply_failed' })
    ]

    expect(filterFirewallApplications(applications, 'calendar')).toEqual([applications[0]])
    expect(filterFirewallApplications(applications, 'ALICE')).toEqual([applications[0]])
    expect(filterFirewallApplications(applications, '10.0.0.0')).toEqual([applications[0]])
    expect(filterFirewallApplications(applications, 'needs attention')).toEqual([applications[1]])
    expect(filterFirewallApplications(applications, 'stopped')).toEqual([applications[1]])
  })

  it('resolves the selected applications that are still visible', () => {
    const applications = [app('a'), app('c')]
    const selectedIds = new Set(['a', 'b', 'c'])

    expect(selectedFirewallApplicationsFromIds(applications, selectedIds)).toEqual(applications)
  })

  it('merges updated applications', () => {
    const applications = [app('a'), app('b'), app('c')]
    const updatedB = app('b', { name: 'Updated B' })
    const updatedC = app('c', { restricted: true })

    expect(mergeFirewallApplications(applications, [updatedB, updatedC])).toEqual([applications[0], updatedB, updatedC])
  })

  it('derives the policy display state', () => {
    expect(firewallPolicyEnforcement(app('a', { policyStatus: 'error', resultCode: 'apply_failed' }))).toMatchObject({
      label: 'Needs attention',
      tone: 'danger'
    })
    expect(firewallPolicyEnforcement(app('b', { restricted: true }))).toMatchObject({
      label: 'Unverified',
      tone: 'warning'
    })
    expect(
      firewallPolicyEnforcement(
        app('c', { status: 'stopped', restricted: true, resultCode: 'applied', policyStatus: 'applied' })
      )
    ).toMatchObject({ label: 'On next start', tone: 'neutral' })
    expect(firewallAccessLabel(app('restricted', { restricted: true }))).toBe('Approved destinations only')
    expect(firewallAccessLabel(app('open', { restricted: false }))).toBe('Unrestricted')
  })
})
