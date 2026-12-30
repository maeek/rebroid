import type { AndroidApplication } from '@/shared/contracts/application'

const approvedDestinationsLabel = 'Approved destinations only'
const internetOnlyLabel = 'Internet only'
const unrestrictedAccessLabel = 'Unrestricted'

/** The three access choices a device's network settings offer, derived from the stored policy flags. */
export type OutboundAccessMode = 'approved' | 'internet' | 'unrestricted'

type OutboundAccessFlags = Pick<AndroidApplication['network']['policy'], 'enabled' | 'allowInternet'>

export const outboundAccessMode = ({ enabled, allowInternet }: OutboundAccessFlags): OutboundAccessMode => {
  if (!enabled) return 'unrestricted'
  return allowInternet ? 'internet' : 'approved'
}

/** The policy flags that store an access choice. */
export const outboundAccessPolicy = (mode: OutboundAccessMode) => ({
  networkPolicyEnabled: mode !== 'unrestricted',
  networkPolicyAllowInternet: mode === 'internet'
})

const accessLabels: Record<OutboundAccessMode, string> = {
  approved: approvedDestinationsLabel,
  internet: internetOnlyLabel,
  unrestricted: unrestrictedAccessLabel
}

export const outboundAccessLabel = (policy: OutboundAccessFlags) => accessLabels[outboundAccessMode(policy)]

const enforcementStates = {
  enforced: {
    id: 'enforced',
    label: 'Enforced',
    tone: 'success',
    description: 'The firewall reported that the saved policy is active.'
  },
  unrestricted: {
    id: 'unrestricted',
    label: 'No app restriction',
    tone: 'neutral',
    description: 'The saved policy allows all outbound destinations.'
  },
  nextStart: {
    id: 'nextStart',
    label: 'On next start',
    tone: 'neutral',
    description: 'The saved policy takes effect when the app starts.'
  },
  starting: {
    id: 'starting',
    label: 'Starting',
    tone: 'neutral',
    description: 'Enforcement is checked as the app starts.'
  },
  inactive: {
    id: 'inactive',
    label: 'Inactive',
    tone: 'neutral',
    description: 'The app is being removed or has been removed.'
  },
  unverified: {
    id: 'unverified',
    label: 'Unverified',
    tone: 'warning',
    description: 'The firewall has yet to confirm the saved policy for this runtime.'
  },
  failed: {
    id: 'failed',
    label: 'Needs attention',
    tone: 'danger',
    description: 'The firewall could not enforce the saved policy. Check firewall health before retrying.'
  }
} as const

type EnforcementId = keyof typeof enforcementStates

export const outboundEnforcementIds = Object.values(enforcementStates).map(({ id }) => id)

export const outboundEnforcementLabel = (id: EnforcementId) => enforcementStates[id].label

export const outboundEnforcement = (
  runtime: AndroidApplication['status']['currentStatus'],
  { enabled, result }: Pick<AndroidApplication['network']['policy'], 'enabled' | 'result'>
) => {
  if (runtime === 'removing' || runtime === 'removed') return enforcementStates.inactive
  if (result?.status === 'error') return enforcementStates.failed
  if (runtime === 'provisioning') return enforcementStates.starting
  if (runtime === 'stopped') return enabled ? enforcementStates.nextStart : enforcementStates.unrestricted
  if (runtime === 'running') {
    if (enabled && result?.status === 'applied') return enforcementStates.enforced
    if (!enabled && result?.code === 'policy_disabled') return enforcementStates.unrestricted
  }
  return enforcementStates.unverified
}
