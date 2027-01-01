import { accountArea } from './areas/account'
import { administrationArea } from './areas/administration'
import { androidArea } from './areas/android'
import { androidMachinesArea } from './areas/android-machines'
import { apksArea } from './areas/apks'
import { automationsArea } from './areas/automations'
import { containerWorkspacesArea } from './areas/container-workspaces'
import { dockerArea } from './areas/docker'
import { externalDevicesArea } from './areas/external-devices'
import { hostsArea } from './areas/hosts'
import { integrationsArea } from './areas/integrations'
import { machineTemplatesArea } from './areas/machine-templates'
import { machinesArea } from './areas/machines'
import { networkingArea } from './areas/networking'
import { remoteDesktopsArea } from './areas/remote-desktops'
import { securityArea } from './areas/security'
import { systemArea } from './areas/system'
import { virtualMachinePagesArea } from './areas/virtual-machine-pages'
import { virtualMachinesArea } from './areas/virtual-machines'
import { workspaceTemplatesArea } from './areas/workspace-templates'
import type { Area, FeatureCheck, PageDefinition } from './area'
import type { ShellUser } from '@/shared/contracts/shell-user'

const areas = [
  machinesArea,
  androidMachinesArea,
  externalDevicesArea,
  virtualMachinePagesArea,
  containerWorkspacesArea,
  remoteDesktopsArea,
  apksArea,
  machineTemplatesArea,
  automationsArea,
  administrationArea,
  hostsArea,
  dockerArea,
  virtualMachinesArea,
  workspaceTemplatesArea,
  androidArea,
  networkingArea,
  systemArea,
  integrationsArea,
  securityArea,
  accountArea
] as const

type PathsOf<Entry> = Entry extends Area<infer Path> ? Path : never
/** Every page of the console, by its route pattern. */
export type AppPath = PathsOf<(typeof areas)[number]>

type RegisteredPage = PageDefinition & { path: AppPath; area: Area }

/** Every page in sidebar order. */
export const appPages: readonly RegisteredPage[] = areas.flatMap(area =>
  Object.entries<PageDefinition>(area.pages).map(([path, page]) => ({ ...page, path: path as AppPath, area }))
)

const pagesByPath = new Map<string, RegisteredPage>(appPages.map(page => [page.path, page]))

export const appPage = (path: AppPath) => pagesByPath.get(path) as RegisteredPage

/** Whether the page shows one named thing, such as a machine or a network, and so goes by its name. */
export const isResourcePage = (path: AppPath) => path.endsWith(']')

/** The nearest page the path goes through. */
const parentOf = ({ path }: RegisteredPage) => {
  let above = path.slice(0, path.lastIndexOf('/'))
  while (above && !pagesByPath.has(above)) above = above.slice(0, above.lastIndexOf('/'))
  return pagesByPath.get(above)
}

/** The pages above a page, outermost first. */
export const pageAncestors = (path: AppPath): RegisteredPage[] => {
  const ancestors: RegisteredPage[] = []
  for (let page = parentOf(appPage(path)); page; page = parentOf(page)) ancestors.unshift(page)
  return ancestors
}

/** The pages to go back to from this one, nearest first, leaving out those about one named thing, such as a machine. */
export const pagesToReturnTo = (path: AppPath) =>
  pageAncestors(path)
    .map(page => page.path)
    .filter(above => !above.includes('['))
    .toReversed()

const allows = ({ feature, access }: Pick<Area, 'feature' | 'access'>, user: ShellUser, enabled: FeatureCheck) =>
  (!feature || enabled(feature)) && (!access || access(user, enabled))

/** Whether the console offers this page to the account now. */
export const isPageVisible = (path: AppPath, user: ShellUser, enabled: FeatureCheck) => {
  const page = appPage(path)
  return allows(page.area, user, enabled) && allows(page, user, enabled)
}
