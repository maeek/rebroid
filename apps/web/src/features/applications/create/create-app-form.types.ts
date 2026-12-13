import type { AppRuntimeSettingsDraft } from '../model/app-runtime-settings'

export type CreateAppFormValues = AppRuntimeSettingsDraft & {
  name: string
  containerImage: string
  customContainerArgs: string
  redroidDisplayProfileId: string
  redroidCustomDisplayWidth: string
  redroidCustomDisplayHeight: string
  redroidCustomDisplayDpi: string
  redroidExtraArgs: string
  networkPolicyEnabled: boolean
  networkPolicyAllowInternet: boolean
  networkPolicyAllowCidrs: string[]
  /** The egress gateway to route the device through from its first start; null is Direct. */
  egressGatewayId: string | null
}
