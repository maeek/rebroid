import type { ElementType } from 'react'
import type shellMessages from '@/i18n/messages/en/shell.json'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ShellUser } from '@/shared/contracts/shell-user'

/** A page name: `shell.navigation.pages.*`. */
export type PageTitleKey = keyof (typeof shellMessages)['navigation']['pages']
/** What a page is for, on the page that lists it: `shell.navigation.descriptions.*`. */
export type PageDescriptionKey = keyof (typeof shellMessages)['navigation']['descriptions']
/** A sidebar group: `shell.navigation.groups.*`. Stable across languages, for remembering which groups are open. */
export type NavigationGroupKey = keyof (typeof shellMessages)['navigation']['groups']
/**
 * Whose health an entry shows: the whole system, Docker with its container runtime, or else the key of an entry in the
 * health answer's `services`, such as `firewall`.
 */
export type NavigationHealthId = 'system' | 'docker' | (string & {})
export type NavigationIcon = ElementType<{ className?: string }>

export type FeatureCheck = (feature: FeatureFlagKey) => boolean

/** What the console shows to whom. The guards in layouts and pages decide access; these only have to agree with them. */
type Visibility = {
  feature?: FeatureFlagKey
  access?: (user: ShellUser, enabled: FeatureCheck) => boolean
}

export type PageDefinition = Visibility & {
  /** The page's one name: its crumb, heading, sidebar entry, search entry and browser tab. */
  title: PageTitleKey
  /** Has an entry in the sidebar, or in its account menu, and in the search menu. */
  nav?: true
  /** Lists the other pages of its area, each with its text from `shell.navigation.descriptions`. */
  sections?: true
  /** Has that entry only for accounts that may not open this other page. */
  navInsteadOf?: string
  /** Has a place in the bottom bar of small screens. */
  bottomBar?: true
  Icon?: NavigationIcon
  healthId?: NavigationHealthId
  /** The search menu can search this page's list. */
  searchList?: true
}

/** One part of the console. Its feature and access apply to every page in it, and the page order is the sidebar's. */
export type Area<Path extends string = string> = Visibility & {
  /** The sidebar group its pages stand in. */
  group?: NavigationGroupKey
  /** The page the group itself links to. */
  index?: NoInfer<Path>
  Icon?: NavigationIcon
  healthId?: NavigationHealthId
  pages: Record<Path, PageDefinition>
}

export const defineArea = <Path extends string>(area: Area<Path>) => area

export const forAdministrators = (user: ShellUser) => user.isPlatformAdmin
