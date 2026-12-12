import { outboundAccessLabel, outboundAccessMode } from '@/shared/model/network/outbound-policy'
import type { AppDefinition } from './app-definition'

type AppOutboundPolicy = Pick<AppDefinition, 'networkPolicyEnabled' | 'networkPolicyAllowInternet'>

const policyFlags = (app: AppOutboundPolicy) => ({
  enabled: app.networkPolicyEnabled,
  allowInternet: app.networkPolicyAllowInternet
})

export const appOutboundAccessMode = (app: AppOutboundPolicy) => outboundAccessMode(policyFlags(app))

export const appOutboundAccessLabel = (app: AppOutboundPolicy) => outboundAccessLabel(policyFlags(app))
