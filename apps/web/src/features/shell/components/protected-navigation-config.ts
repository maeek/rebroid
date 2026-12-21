import type { ElementType } from 'react'
import {
  IconArchive,
  IconBox,
  IconBrandDocker,
  IconBrowser,
  IconCalendarTime,
  IconCast,
  IconChartHistogram,
  IconDatabase,
  IconDatabaseCog,
  IconDeviceMobile,
  IconDeviceDesktop,
  IconDeviceMobileShare,
  IconDevices,
  IconFileCheck,
  IconHistory,
  IconHome,
  IconLogs,
  IconNetwork,
  IconPackage,
  IconPuzzle,
  IconSchema,
  IconServer,
  IconServer2,
  IconServerSpark,
  IconSettings,
  IconShield,
  IconShieldCheck,
  IconShieldLock,
  IconStack2,
  IconTextRecognition,
  IconToggleLeft,
  IconTemplate,
  IconTopologyStar3,
  IconUser,
  IconUsers,
  IconWorld,
  IconWorldShare
} from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import type { NavigationHealthId } from './platform-health-context'
import type shellMessages from '@/i18n/messages/en/shell.json'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ShellUser } from '@/shared/contracts/shell-user'

type NavigationPageKey = keyof (typeof shellMessages)['navigation']['pages']
type NavigationGroupKey = keyof (typeof shellMessages)['navigation']['groups']
/** Names a navigation page or group in the active language: `shell.navigation.pages.*` or `shell.navigation.groups.*`. */
export type NavigationLabels = {
  page: (key: NavigationPageKey) => string
  group: (key: NavigationGroupKey) => string
}

export type NavigationVariant = 'sidebar' | 'rail' | 'drawer'

export type NavigationItem = {
  name: string
  href: string
  Icon: ElementType<{ className?: string }>
  feature?: FeatureFlagKey
  healthId?: NavigationHealthId
  /** The Administration entry in the workspace list, wherever it leads. */
  administration?: true
  shortcut?: { href: string; label: string; feature?: FeatureFlagKey }
}

export function workspaceDestinations(
  user: ShellUser,
  workflowCatalogEnabled: boolean,
  labels: NavigationLabels,
  surface: 'all' | 'bottom-bar' = 'all'
): NavigationItem[] {
  const devices: NavigationItem = { name: labels.page('machines'), Icon: IconDevices, href: '/machines' }
  const workflows: NavigationItem = { name: labels.page('workflows'), Icon: IconSchema, href: '/automations' }
  const packages: NavigationItem = { name: labels.page('registry'), Icon: IconPackage, href: '/registry' }
  const overview: NavigationItem = { name: labels.page('overview'), Icon: IconHome, href: '/' }
  const destinations = surface === 'all' ? [overview, devices] : [devices]
  if (surface === 'all' && (user.isPlatformAdmin || user.canBrowseApks || user.canReviewApks))
    destinations.push(packages)
  if (user.canManageWorkflows && workflowCatalogEnabled) destinations.push(workflows)
  else if (user.canInspectRuns) destinations.push({ ...workflows, href: '/automations/runs/active' })
  if (surface === 'bottom-bar') return destinations
  if (user.isPlatformAdmin) {
    destinations.push({
      name: labels.page('administration'),
      Icon: IconSettings,
      href: '/admin',
      healthId: 'system',
      administration: true
    })
  } else if (user.canReviewApks) {
    destinations.push({
      name: labels.page('administration'),
      Icon: IconSettings,
      href: '/registry?view=review',
      administration: true
    })
  }
  return destinations
}

const inAdministration = (path: string) =>
  ['/admin', '/platform', '/runtime', '/security', '/system'].some(root => isNavigationDestinationActive(path, root))

export function workspaceDestinationActive(path: string, href: string) {
  if (href === '/admin') return inAdministration(path)
  if (href === '/') return path === '/'
  return isNavigationDestinationActive(path, href)
}

export type NavigationGroup = {
  /** Stable across languages, for remembering which groups are open. */
  id: NavigationGroupKey
  label: string
  Icon: NavigationItem['Icon']
  href?: string
  items: NavigationItem[]
  healthId?: NavigationHealthId
  /** The group shows only while this feature is on; its items can carry their own flags too. */
  feature?: FeatureFlagKey
}

export const hasChildWithSameHealth = (healthId: NavigationHealthId | undefined, items: NavigationItem[]) =>
  healthId !== undefined && items.some(item => item.healthId === healthId)

type NavigationItemSource = Omit<NavigationItem, 'name'> & { name: NavigationPageKey }
type NavigationGroupSource = Omit<NavigationGroup, 'label' | 'items'> & { items: NavigationItemSource[] }

const adminSections: NavigationGroupSource[] = [
  {
    id: 'docker',
    Icon: IconBrandDocker,
    feature: 'feature.docker',
    items: [
      { name: 'dockerOverview', href: '/runtime/docker', Icon: IconBrandDocker, healthId: 'docker' },
      { name: 'containers', href: '/runtime/containers', Icon: IconBox },
      { name: 'images', href: '/runtime/images', Icon: IconStack2 },
      { name: 'networks', href: '/runtime/networks', Icon: IconNetwork },
      { name: 'volumes', href: '/runtime/volumes', Icon: IconDatabase }
    ]
  },
  {
    id: 'virtualMachines',
    Icon: IconDeviceDesktop,
    items: [
      { name: 'vmHosts', href: '/virtual-machines/hosts', Icon: IconServer2, feature: 'feature.virtual-machines' },
      {
        name: 'vmMachines',
        href: '/virtual-machines/machines',
        Icon: IconDeviceDesktop,
        feature: 'feature.virtual-machines'
      },
      {
        name: 'vmNetworks',
        href: '/virtual-machines/networks',
        Icon: IconTopologyStar3,
        feature: 'feature.virtual-machines'
      },
      {
        name: 'vmStoragePools',
        href: '/virtual-machines/storage-pools',
        Icon: IconDatabaseCog,
        feature: 'feature.virtual-machines'
      },
      {
        name: 'vmTemplates',
        href: '/virtual-machines/templates',
        Icon: IconTemplate,
        feature: 'feature.virtual-machines'
      }
    ]
  },
  {
    id: 'android',
    Icon: IconDeviceMobile,
    feature: 'feature.android',
    items: [
      { name: 'androidDefaults', href: '/platform/runtime', Icon: IconDeviceMobile },
      { name: 'sessions', href: '/platform/casting', Icon: IconCast, healthId: 'display' },
      { name: 'viewerDefaults', href: '/platform/console', Icon: IconBrowser },
      {
        name: 'externalDevices',
        href: '/platform/external-adb',
        Icon: IconDeviceMobileShare,
        feature: 'feature.external-devices'
      }
    ]
  },
  {
    id: 'networking',
    Icon: IconWorld,
    items: [
      {
        name: 'firewall',
        href: '/security/firewall',
        Icon: IconShield,
        feature: 'feature.firewall',
        healthId: 'firewall'
      },
      {
        name: 'egressGateways',
        href: '/security/egress-gateways',
        Icon: IconWorldShare,
        feature: 'feature.egress-gateways'
      }
    ]
  },
  {
    id: 'system',
    Icon: IconServer,
    healthId: 'system',
    items: [
      // Search only: the sidebar reaches System info from its own Overview link.
      { name: 'systemInfo', href: '/platform', Icon: IconChartHistogram },
      { name: 'systemMetrics', href: '/platform/services', Icon: IconServerSpark, healthId: 'system' },
      { name: 'featureManagement', href: '/platform/features', Icon: IconToggleLeft },
      { name: 'maintenanceTasks', href: '/platform/scheduler', Icon: IconCalendarTime },
      { name: 'backups', href: '/platform/backups', Icon: IconArchive },
      { name: 'serviceLogs', href: '/platform/logging', Icon: IconLogs }
    ]
  },
  {
    id: 'integrations',
    Icon: IconPuzzle,
    items: [
      { name: 'aiProviders', href: '/platform/ai', Icon: GradientSparklesIcon, feature: 'feature.ai' },
      {
        name: 'ocrConfiguration',
        href: '/platform/ocr',
        Icon: IconTextRecognition,
        feature: 'feature.ocr',
        healthId: 'ocr'
      }
    ]
  },
  {
    id: 'security',
    Icon: IconUsers,
    items: [
      { name: 'users', href: '/security/users', Icon: IconUser },
      { name: 'groups', href: '/security/groups', Icon: IconUsers },
      { name: 'accountPolicy', href: '/security/account-policy', Icon: IconShieldLock },
      { name: 'auditLog', href: '/security/audit-log', Icon: IconHistory },
      { name: 'securityAudit', href: '/security/security-audit', Icon: IconShieldCheck }
    ]
  }
]

export function administrationSections(
  user: Pick<ShellUser, 'isPlatformAdmin' | 'canReviewApks'>,
  enabled: (feature: FeatureFlagKey) => boolean,
  labels: NavigationLabels
): NavigationGroup[] {
  const review: NavigationItem = { name: labels.page('apkReview'), Icon: IconFileCheck, href: '/registry?view=review' }
  if (!user.isPlatformAdmin) {
    return user.canReviewApks
      ? [{ id: 'security', label: labels.group('security'), Icon: IconShield, items: [review] }]
      : []
  }
  return adminSections
    .filter(group => !group.feature || enabled(group.feature))
    .map(group => ({
      ...group,
      label: labels.group(group.id),
      items: [
        ...group.items
          .filter(item => !item.feature || enabled(item.feature))
          .map(item => ({ ...item, name: labels.page(item.name) }))
      ]
    }))
    .filter(group => group.items.length > 0)
}

export const adminDestinationActive = (path: string, href: string) =>
  isNavigationDestinationActive(path, href, href === '/platform')

export const variantStyles = {
  sidebar: {
    root: 'w-full py-4 flex flex-col px-3',
    sectionHeader: 'flex min-h-6 items-center justify-between gap-2 px-2 pb-1',
    sectionTitle: 'text-xs font-medium text-foreground-muted max-lg:text-xs',
    sectionAction:
      'flex size-5 shrink-0 items-center justify-center rounded-full text-foreground-muted transition hover:bg-primary/15 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
    sectionActionIcon: 'size-4 stroke-current',
    list: 'flex w-full flex-col gap-0.5 pb-4',
    item: 'flex gap-2 justify-start items-center px-2 py-1 hover:bg-control-hover rounded-control text-foreground cursor-pointer',
    activeItem: 'bg-accent text-accent-foreground!',
    iconWrap: 'size-6 rounded-control flex shrink-0 justify-center items-center',
    icon: 'size-4.5 stroke-current',
    label: 'text-sm max-lg:text-inherit',
    nestedList: 'ml-5 min-h-0 space-y-0.5 border-l border-surface-border py-1 pl-2',
    nestedItem:
      'flex min-w-0 items-center gap-2 rounded-control px-2 py-1 text-sm text-foreground-muted transition hover:bg-control-hover hover:text-foreground',
    nestedActiveItem: 'bg-accent text-accent-foreground!',
    nestedIconWrap: 'flex size-6 shrink-0 items-center justify-center rounded-control',
    nestedIcon: 'size-4 stroke-current',
    toggleSlot: 'grid w-8 shrink-0 place-items-center',
    toggleButton:
      'flex w-8 shrink-0 items-center justify-center rounded-control text-foreground-muted transition hover:bg-control-hover hover:text-foreground'
  },
  rail: {
    root: 'flex w-full flex-col px-2 py-4',
    sectionHeader: 'flex justify-center has-[a]:mb-1',
    sectionTitle: 'sr-only',
    sectionAction:
      'touch-control flex size-8 shrink-0 items-center justify-center rounded-control text-foreground-muted hover:bg-control-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
    sectionActionIcon: 'size-4 stroke-current',
    list: 'grid justify-items-center gap-1 mb-3 border-b border-surface-border/60 pb-3 last-of-type:mb-0 last-of-type:border-b-0',
    item: 'touch-control flex size-9 shrink-0 items-center justify-center rounded-control text-foreground hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-ring',
    activeItem: 'bg-accent text-accent-foreground!',
    iconWrap: 'flex size-6 shrink-0 items-center justify-center',
    icon: 'size-4.5 stroke-current',
    label: 'sr-only'
  },
  drawer: {
    root: 'flex flex-col p-4',
    sectionHeader: 'flex items-center justify-between gap-2 px-2 pb-4',
    sectionTitle: 'text-sm font-medium text-foreground-muted max-lg:text-sm',
    sectionAction:
      'touch-control flex size-5 shrink-0 items-center justify-center rounded-full text-foreground-muted transition hover:bg-control hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
    sectionActionIcon: 'size-4 stroke-current',
    list: 'w-full pb-6 flex flex-col',
    item: 'flex min-h-12 items-center justify-start gap-2 rounded-control px-2 text-foreground hover:bg-control-hover hover:text-foreground cursor-pointer',
    activeItem: 'bg-control',
    iconWrap: 'size-8 rounded-control flex shrink-0 justify-center items-center',
    icon: 'size-5 max-lg:size-5 stroke-current',
    label: 'text-base max-lg:text-inherit text-inherit',
    nestedList: 'min-h-0 space-y-1 py-1 pl-8',
    nestedItem:
      'touch-control flex gap-2 justify-start items-center px-2 py-1 max-lg:py-2 hover:bg-control-hover rounded-control text-foreground hover:text-foreground cursor-pointer',
    nestedActiveItem: 'bg-control',
    nestedIconWrap: 'flex size-7 shrink-0 items-center justify-center rounded-control',
    nestedIcon: 'size-4 stroke-current',
    toggleSlot: 'grid w-11 shrink-0 place-items-center',
    toggleButton:
      'touch-control flex w-11 shrink-0 items-center justify-center rounded-control text-foreground-muted transition hover:bg-control hover:text-foreground'
  }
} as const

export const isNavigationDestinationActive = (pathname: string, href: string, exact = false) =>
  exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)

/** A recent machine shows only while the feature of its kind is on: external devices or virtual machines. */
export const isRecentAppVisible = (
  app: { connectionHref?: string | null; vm?: unknown },
  enabled: (feature: FeatureFlagKey) => boolean
) => (!app.connectionHref || enabled('feature.external-devices')) && (!app.vm || enabled('feature.virtual-machines'))
