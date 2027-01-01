import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/messages/en/shell.json'
import { appPages, pagesToReturnTo } from './pages'

const appRoot = join(__dirname, '../../app')
const routeOf = (file: string) =>
  `/${file
    .split('/')
    .slice(0, -1)
    .filter(segment => !segment.startsWith('('))
    .join('/')}`

/** The last is for tests; the others only send on to a page of the account. */
const unnamed = ['/', '/automations', '/registry', '/skeleton-contract-test']
const pageFiles = globSync('**/page.tsx', { cwd: appRoot })
  .map(file => ({ route: routeOf(file), source: readFileSync(join(appRoot, file), 'utf8') }))
  .filter(({ route }) => !unnamed.includes(route))

const registered = appPages.map(page => page.path)

describe('the page registry', () => {
  it('has exactly the pages of the app', () => {
    expect(registered.toSorted()).toEqual(pageFiles.map(file => file.route).toSorted())
  })

  it.each(pageFiles)('names the browser tab of $route', ({ route, source }) => {
    expect(source).toContain(`pageMetadata('${route}')`)
  })

  it('refers only to pages and names that exist', () => {
    const references = appPages.flatMap(({ navInsteadOf, area }) => [navInsteadOf, area.index])
    for (const reference of references) if (reference) expect(registered).toContain(reference)
    for (const { title } of appPages) expect(en.navigation.pages).toHaveProperty(title)
  })

  it.each([
    ['feature.android', /^\/(?:machines\/(?:new\/)?android|viewer\/devices|registry\/apks)(?:\/|$)/],
    ['feature.external-devices', /^\/machines\/external\//],
    ['feature.virtual-machines', /^\/(?:machines\/(?:new\/)?vm|viewer\/vm|registry\/templates)(?:\/|$)/],
    [
      'feature.container-workspaces',
      /^\/(?:machines\/(?:new\/container|containers)|viewer\/containers|admin\/workspaces)(?:\/|$)/
    ],
    ['feature.remote-desktops', /^\/(?:machines\/(?:new\/)?remote|viewer\/remote)(?:\/|$)/]
  ])('puts every page of machines behind %s', (feature, paths) => {
    const pages = appPages.filter(page => paths.test(page.path))
    expect(pages).not.toHaveLength(0)
    expect(new Set(pages.map(page => page.area.feature))).toEqual(new Set([feature]))
  })

  it('goes back from a tab of one machine or workflow to the list it is in', () => {
    expect(pagesToReturnTo('/machines/vm/[hostId]/[uuid]/snapshots')[0]).toBe('/machines')
    expect(pagesToReturnTo('/automations/workflows/[id]')[0]).toBe('/automations/workflows')
  })

  it('uses every page name it has', () => {
    expect(Object.keys(en.navigation.pages).toSorted()).toEqual(
      [...new Set(appPages.map(page => page.title))].toSorted()
    )
  })

  it('describes every page that a section page lists, and no other', () => {
    const areas = appPages.filter(page => page.sections).map(page => page.area)
    const listed = appPages.filter(page => page.nav && !page.sections && areas.includes(page.area))
    expect(Object.keys(en.navigation.descriptions).toSorted()).toEqual(listed.map(page => page.title).toSorted())
  })
})
