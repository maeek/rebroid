import type { ComponentType } from 'react'
import type authMessages from '@/i18n/messages/en/auth.json'
import type featureMessages from '@/i18n/messages/en/platformFeatures.json'
import type backupMessages from '@/i18n/messages/en/settingsBackups.json'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ComposePartId } from '@/shared/model/deployment/compose-parts'
import type { DocsReference } from '@/shared/model/docs-links'
import type { PermissionMap } from '@/shared/permissions/permissions'
import type { Route } from 'next'

type CapabilityIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>

type BackupParts = (typeof backupMessages)['parts']

/** What the console says about a feature before it makes a backup, as keys of `settingsBackups.parts`. */
export type BackupPresentation = {
  /** What a backup holds of it. */
  holds?: ReadonlyArray<keyof BackupParts['holds']>
  /** What the keys in a backup open. */
  keys?: ReadonlyArray<keyof BackupParts['keys']>
  /** What people have to back up on their own. */
  leavesOut?: ReadonlyArray<keyof BackupParts['leavesOut']>
}

export type FeaturePresentation = {
  /** `platformFeatures.names.*`. */
  name: keyof (typeof featureMessages)['names']
  Icon: CapabilityIcon
  /** Its place among all features, lowest first. */
  order: number
  /** `platformFeatures.groups.*`. */
  group: 'usage' | 'automation' | 'devices' | 'platform'
  /** The guide that says how to set it up or use it. */
  docs: DocsReference
  /** What it needs from the Compose file, besides what the features it depends on need. */
  deployment?: readonly ComposePartId[]
  /** Where the feature is managed or used, linked only where it is supported. */
  destination?: {
    /** `platformFeatures.destinations.*`. */
    label: keyof (typeof featureMessages)['destinations']
    href: Route
    /** The link stays while the feature is off. */
    whileOff?: true
  }
  /** Left out where a backup has nothing of the feature alone. */
  backup?: BackupPresentation
}

export type SetupPresentation = {
  Icon: CapabilityIcon
  /** The option's title and description under `auth.usageSetup`. */
  messages: `options.${Exclude<keyof (typeof authMessages)['usageSetup']['options'], 'label'>}`
}

export type MachineAccount = { permissions: PermissionMap; isPlatformAdmin: boolean }

export type MachineKind = {
  feature: FeatureFlagKey
  /** Its place in the New chooser, lowest first. */
  order: number
  /** Where adding one starts. */
  newHref: Route
  /** Permission only; `addableKinds` adds the feature. */
  mayAdd: (account: MachineAccount) => boolean
}

/**
 * How the console shows one capability of `@rebroid/core/capabilities`: each of its features, its choice in the usage
 * setup, and the kinds of machine it adds, which `shared/model/machines/machine-kinds.ts` lists.
 *
 * Annotate a presentation with it instead of using `satisfies`: page addresses are typed by the navigation areas, whose
 * rules need the kinds of machine, so an inferred type would depend on itself.
 */
export type CapabilityPresentation<Capability extends { features: object }, KindId extends string = never> = {
  features: Record<keyof Capability['features'], FeaturePresentation>
} & (Capability extends { setup: { id: infer OptionId extends string } }
  ? { setup: Record<OptionId, SetupPresentation> }
  : unknown) &
  ([KindId] extends [never] ? unknown : { machineKinds: Record<KindId, MachineKind> })
