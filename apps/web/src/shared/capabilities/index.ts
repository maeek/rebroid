import { agents } from './agents'
import { android } from './android'
import { automations } from './automations'
import { containerWorkspaces } from './container-workspaces'
import { docker } from './docker'
import { images } from './images'
import { limits } from './limits'
import { networking } from './networking'
import { remoteDesktops } from './remote-desktops'
import { virtualMachines } from './virtual-machines'
import type { FeaturePresentation, SetupPresentation } from './definition'
import type { FeatureFlagKey, UsageSetupOptionId } from '@/shared/contracts/feature-flags'

/** One per capability of `@rebroid/core/capabilities`. Everything below derives from this list. */
const capabilities = [
  docker,
  android,
  networking,
  automations,
  images,
  limits,
  virtualMachines,
  containerWorkspaces,
  remoteDesktops,
  agents
] as const

type Capability = (typeof capabilities)[number]
type KeyOf<T> = T extends unknown ? keyof T : never
type MachineKindsOf<C> = C extends { machineKinds: infer Kinds } ? Kinds : never

/** Every kind of machine that a capability adds. */
export type MachineKindId = KeyOf<MachineKindsOf<Capability>>

type Merged<T> = (T extends unknown ? (part: T) => void : never) extends (whole: infer Whole) => void ? Whole : never
const merge = <T extends object>(parts: readonly T[]) => Object.assign({}, ...parts) as Merged<T>

// A feature or setup option that no capability above presents is a type error here.
export const featurePresentations: Readonly<Record<FeatureFlagKey, FeaturePresentation>> = merge(
  capabilities.map(capability => capability.features)
)
export const setupPresentations: Readonly<Record<UsageSetupOptionId, SetupPresentation>> = merge(
  capabilities.flatMap(capability => ('setup' in capability ? capability.setup : []))
)
