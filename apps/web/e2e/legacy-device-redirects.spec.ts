import { expect, test } from '@playwright/test'

const cases = [
  ['/devices?status=error', '/machines?status=error'],
  ['/devices/new?kind=managed', '/machines/new/android?kind=managed'],
  ['/devices/external/phone-1?view=connection', '/machines/external/phone-1?view=connection'],
  ['/devices/app-1?view=network', '/machines/android/app-1?view=network'],
  ['/apks?apk=apk-1', '/registry?apk=apk-1'],
  ['/admin/apk-review?status=blocked', '/registry?view=review&status=blocked']
] as const

for (const [from, to] of cases) {
  test(`${from} redirects permanently to ${to}`, async ({ request }) => {
    const response = await request.get(from, { maxRedirects: 0 })
    expect(response.status()).toBe(308)
    const location = new URL(response.headers().location, 'http://localhost')
    expect(location.pathname + location.search).toBe(to)
  })
}
