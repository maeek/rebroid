import {
  IconAppWindow,
  IconArchive,
  IconBellRinging,
  IconBox,
  IconCalendarTime,
  IconDatabase,
  IconDatabaseCog,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconDeviceMobileShare,
  IconHistory,
  IconNetwork,
  IconPackage,
  IconPackages,
  IconSchema,
  IconServer2,
  IconStack2,
  IconTemplate,
  IconTopologyStar3,
  IconUser,
  IconUsers,
  IconWebhook,
  IconWorldShare
} from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import type { NavigationIcon } from './area'

/**
 * The one icon of each type of resource. The navigation, the search results, the rows of a list and the headings of
 * pages all take it from here, so a type looks the same everywhere.
 */
export const resourceIcons = {
  aiProvider: GradientSparklesIcon,
  alert: IconBellRinging,
  androidDevice: IconDeviceMobile,
  apk: IconPackage,
  backup: IconArchive,
  container: IconBox,
  egressGateway: IconWorldShare,
  externalDevice: IconDeviceMobileShare,
  group: IconUsers,
  host: IconServer2,
  image: IconStack2,
  imageRegistry: IconPackages,
  machineTemplate: IconTemplate,
  maintenanceTask: IconCalendarTime,
  network: IconNetwork,
  run: IconHistory,
  schedule: IconCalendarTime,
  storagePool: IconDatabaseCog,
  user: IconUser,
  virtualMachine: IconDeviceDesktop,
  virtualMachineNetwork: IconTopologyStar3,
  volume: IconDatabase,
  webhook: IconWebhook,
  workflow: IconSchema,
  workspace: IconAppWindow
} as const satisfies Record<string, NavigationIcon>

export type ResourceType = keyof typeof resourceIcons
