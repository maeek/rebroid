import { appPage, appPages, isPageVisible, type AppPath } from './pages'
import type { Area, FeatureCheck, NavigationGroupKey, NavigationHealthId, NavigationIcon, PageTitleKey } from './area'
import type { ShellUser } from '@/shared/contracts/shell-user'
import type { Route } from 'next'

export type NavigationPage = {
  title: PageTitleKey
  /** Listed pages take no parameters, so the pattern is the address. */
  href: Route
  Icon: NavigationIcon
  healthId?: NavigationHealthId
}

export type NavigationPageGroup = {
  id: NavigationGroupKey
  Icon: NavigationIcon
  healthId?: NavigationHealthId
  /** The page the group itself links to. */
  href?: Route
  items: NavigationPage[]
}

const visiblePages = (user: ShellUser, enabled: FeatureCheck) =>
  appPages.flatMap(page => {
    const { path, title, Icon, healthId, navInsteadOf } = page
    if (!Icon || !isPageVisible(path, user, enabled)) return []
    if (navInsteadOf && isPageVisible(navInsteadOf as AppPath, user, enabled)) return []
    return [{ page, entry: { title, href: path as Route, Icon, healthId } satisfies NavigationPage }]
  })

const listed = (user: ShellUser, enabled: FeatureCheck, areas: readonly Area[]) =>
  visiblePages(user, enabled).filter(({ page }) => page.nav && areas.includes(page.area))

/** The entries of the area a page belongs to. */
export const areaNavigation = (path: AppPath, user: ShellUser, enabled: FeatureCheck): NavigationPage[] =>
  listed(user, enabled, [appPage(path).area]).map(({ entry }) => entry)

/** The other entries of the area whose sections a page lists. */
export const sectionNavigation = (path: AppPath, user: ShellUser, enabled: FeatureCheck) =>
  areaNavigation(path, user, enabled).filter(page => page.href !== path)

export const bottomBarNavigation = (user: ShellUser, enabled: FeatureCheck): NavigationPage[] =>
  visiblePages(user, enabled)
    .filter(({ page }) => page.bottomBar)
    .map(({ entry }) => entry)

/** The sidebar groups with at least one page for the account. */
export const navigationGroups = (user: ShellUser, enabled: FeatureCheck): NavigationPageGroup[] =>
  [...new Set(appPages.map(page => page.area))].flatMap(area => {
    const { group: id, Icon, index } = area
    const pages = listed(user, enabled, [area]).map(({ entry }) => entry)
    if (!id || !Icon || !pages.length) return []
    const indexPage = pages.find(page => page.href === index)
    // A page that only lists the others is nothing without them.
    if (index && appPage(index as AppPath).sections && pages.length === 1) return []
    return [
      {
        id,
        Icon,
        healthId: area.healthId ?? indexPage?.healthId,
        href: indexPage?.href,
        items: pages.filter(page => page !== indexPage)
      }
    ]
  })

/** Every page the search menu offers. */
export const searchablePages = (user: ShellUser, enabled: FeatureCheck): NavigationPage[] =>
  visiblePages(user, enabled)
    .filter(({ page }) => page.nav)
    .map(({ entry }) => entry)

/** Whether the address is the given page or one below it. */
export const isAt = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`)

/** The entry the current page stands under: the closest of the listed addresses. */
export const activeNavigationHref = (pathname: string, hrefs: readonly Route[]) =>
  hrefs.filter(href => isAt(pathname, href)).toSorted((left, right) => right.length - left.length)[0]

/** Whether the search menu can search the list on this page. */
export const hasSearchableList = (pathname: string) =>
  appPages.some(
    page => page.searchList && new RegExp(`^${page.path.replace(/\[\w+\]/g, '[A-Za-z0-9_-]{1,128}')}$`).test(pathname)
  )
