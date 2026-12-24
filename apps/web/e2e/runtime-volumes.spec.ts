import { expect, test, type Page } from '@playwright/test'

const openVolumes = async (page: Page, view: string) => {
  await page.route('**/api/bff/shell/recent-devices', route =>
    route.fulfill({ json: { ok: true, data: [], requestId: 'preview' } })
  )
  await page.goto(`/skeleton-contract-test?editor=volumes&view=${view}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Volumes' })).toBeVisible()
}

const grid = (page: Page) => page.getByRole('region', { name: 'Docker volumes', exact: true })

const expectNoHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

test('volumes of removed devices are explained once, with a way to list only them', async ({ page }) => {
  await openVolumes(page, 'normal')

  const notice = page.getByRole('status').filter({ hasText: '2 volumes belong to removed machines' })
  await expect(notice).toContainText('(3.74 GB)')
  await expect(notice.getByRole('button', { name: 'Show only these' })).toBeVisible()
  await expect(grid(page).getByText('Removed machine')).toHaveCount(2)
  // The raw device ID stays out of the row; it is in the badge's tooltip.
  await expect(grid(page).getByText('3f1c9a52-7d0e-4c55-9a7e-0f6b2d1e8c44')).toHaveCount(0)
  await expect(grid(page).getByText("Couldn't measure again")).toBeVisible()
  await expect(grid(page).getByText('Not measured')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '1 volume has not been measured' })).toContainText(
    'Measure Docker volume sizes'
  )
  await expect(page.getByRole('button', { name: 'Measure sizes' }).first()).toBeEnabled()
  await expect(grid(page).getByRole('link', { name: 'rebroid-app-1c9e7b42-data', exact: true })).toHaveAttribute(
    'href',
    '/admin/docker/volumes/local/rebroid-app-1c9e7b42-data'
  )
  await expectNoHorizontalScroll(page)
})

test('a removed-device filter lists only their volumes and offers the way back', async ({ page }) => {
  await openVolumes(page, 'removed')

  await expect(grid(page).getByText('Removed machine')).toHaveCount(2)
  await expect(grid(page).getByRole('link', { name: 'Pixel 8 test' })).toHaveCount(0)
  const notice = page.getByRole('status').filter({ hasText: '2 volumes belong to removed machines' })
  await expect(notice).toContainText('choose Remove selected')
  await expect(notice.getByRole('link', { name: 'Android defaults' })).toHaveAttribute(
    'href',
    '/admin/android/defaults'
  )
  await expect(notice.getByRole('button', { name: 'Show all volumes' })).toBeVisible()
})

test('measuring shows how many sizes are left and fills them in as they arrive', async ({ page }) => {
  const measured = {
    hostId: 'local',
    hostName: 'This host',
    name: 'rebroid-app-6a0d2f51-data',
    driver: 'local',
    scope: 'local',
    createdAt: null,
    labels: {},
    managed: true,
    applicationId: null,
    applicationName: null,
    profile: null,
    orphaned: false,
    containers: [],
    size: {
      volumeName: 'rebroid-app-6a0d2f51-data',
      bytes: 1024 ** 3,
      measuredAt: new Date().toISOString(),
      state: 'measured',
      failure: null
    }
  }
  await page.route('**/api/bff/platform/volumes*', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'preview',
        data: {
          items: [measured],
          hosts: [{ id: 'local', name: 'This host' }],
          unavailableHosts: [],
          summary: { orphanedCount: 0, orphanedBytes: 0, measuringCount: 0 },
          facets: { drivers: ['local'], applications: [], applicationNames: {} }
        }
      }
    })
  )
  await openVolumes(page, 'measuring')

  const progress = page.getByRole('status').filter({ hasText: 'Measuring volume sizes' })
  await expect(progress).toContainText('4 volumes left')
  await expect(page.getByRole('button', { name: 'Measure sizes' })).toBeDisabled()
  await expect(grid(page).getByText('Measuring…').first()).toBeVisible()

  // The next poll finds nothing left to measure.
  await expect(progress).toHaveCount(0, { timeout: 10_000 })
  await expect(grid(page).getByText('1.00 GB')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Measure sizes' }).first()).toBeEnabled()
})

test('without a helper image the page says why sizes are missing and what to change', async ({ page }) => {
  await openVolumes(page, 'unavailable')

  const notice = page.getByRole('status').filter({ hasText: 'Volume sizes are unavailable' })
  await expect(notice).toContainText('BACKUP_HELPER_IMAGE')
  await expect(grid(page).getByText('Unavailable').first()).toBeVisible()
})

test('an empty volume list says so', async ({ page }) => {
  await openVolumes(page, 'empty')

  await expect(page.getByRole('status').filter({ hasText: 'removed machines' })).toHaveCount(0)
  await expect(page.getByText('No Rebroid-managed volumes')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show all Docker resources' })).toBeVisible()
})

const openVolume = async (page: Page, view: string, tab = 'overview') => {
  await page.route('**/api/bff/shell/recent-devices', route =>
    route.fulfill({ json: { ok: true, data: [], requestId: 'preview' } })
  )
  await page.goto(`/skeleton-contract-test?editor=volume&view=${view}&tab=${tab}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

test('a volume page shows where it lives, who owns it and who mounts it', async ({ page }) => {
  await openVolume(page, 'measured')

  await expect(page.getByRole('heading', { level: 1, name: 'rebroid-app-6a0d2f51-data' })).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Volumes' })
  ).toHaveAttribute('href', '/admin/docker/volumes')
  await expect(page.getByText('/var/lib/docker/volumes/rebroid-app-6a0d2f51-data/_data')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pixel 8 test' }).first()).toHaveAttribute(
    'href',
    '/machines/android/6a0d2f51-8b3c-4f7e-9c21-5d4e3b2a1f00'
  )
  await expect(page.getByRole('link', { name: 'rebroid-app-6a0d2f51', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Measure again' })).toBeEnabled()
  await expectNoHorizontalScroll(page)
})

test('a volume that could not be measured says why and keeps its last size', async ({ page }) => {
  await openVolume(page, 'failed')

  const notice = page.getByRole('status').filter({ hasText: "Couldn't measure this volume" })
  await expect(notice).toContainText('no such file or directory')
  await expect(page.getByText('Last measured size')).toBeVisible()
  await expectNoHorizontalScroll(page)
})

test('a volume never measured says how to measure it', async ({ page }) => {
  await openVolume(page, 'unmeasured')

  await expect(page.getByText(/Measuring scans every file/)).toContainText('Measure Docker volume sizes')
  await expect(page.getByRole('link', { name: 'Maintenance tasks' })).toHaveAttribute(
    'href',
    '/admin/system/maintenance-tasks'
  )
  await expect(page.getByRole('button', { name: 'Measure', exact: true })).toBeEnabled()
})

test("a volume's Inspect tab shows Docker's raw output", async ({ page }) => {
  await openVolume(page, 'measured', 'inspect')

  await expect(page.getByText('Everything Docker reports about this volume.')).toBeVisible()
  await expect(page.getByText('Mountpoint').first()).toBeVisible()
})
