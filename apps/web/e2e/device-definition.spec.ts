import { expect, type Page } from '@playwright/test'
import { test } from './test'

const sha256 = 'ab'.repeat(32)
const definition = (name = 'Signal') => `apiVersion: rebroid.io/device/v1
kind: ManagedDevice
metadata:
  name: ${name}
spec:
  runtime:
    args: "androidboot.redroid_width=1080 ro.foo=bar"
    resources: { memoryMb: 2048, cpus: 2 }
  apk:
    package: org.thoughtcrime.securesms
    sha256: ${sha256}
    fileName: Signal-7.21.apk
  network:
    firewall: true
    allowInternet: false
    allowCidrs: [10.20.0.0/16]
    egressGateway: Mars relay
  session:
    idleTimeout: 15m
`

const pick = (page: Page, name: string, text: string) =>
  page.getByLabel('Device definition file').setInputFiles({
    name,
    mimeType: 'application/yaml',
    buffer: Buffer.from(text)
  })

const nameField = (page: Page) => page.getByRole('textbox', { name: /Name/ })

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('a definition file fills the create form and says what to review', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=app')

  await pick(
    page,
    'broken.yaml',
    'apiVersion: rebroid.io/device/v1\nkind: ManagedDevice\nspec:\n  runtime:\n    imagee: x\n'
  )
  const failure = page.getByTestId('toast-danger').filter({ hasText: 'Could not import the file' })
  await expect(failure).toContainText('Unknown key spec.runtime.imagee. The form was not changed.')
  await expect(nameField(page)).toHaveValue('')

  await pick(page, 'signal.rebroid.yaml', definition())
  const notice = page.getByRole('status').filter({ hasText: 'Filled from signal.rebroid.yaml' })
  await expect(notice).toContainText('The file set the name, runtime arguments, resource limits, network access, and')
  await expect(notice).toContainText('APK not found. The file expects Signal-7.21.apk (org.thoughtcrime.securesms)')
  await expect(notice).toContainText('spec.network.egressGateway (Mars relay): No egress gateway has this name')
  await expect(failure).toHaveCount(0)
  await expect(nameField(page)).toHaveValue('Signal')
  // The file's extra arguments are visible without opening anything.
  await expect(page.getByRole('textbox', { name: 'Additional ReDroid arguments' })).toHaveValue('ro.foo=bar')
  await page.screenshot({ path: testInfo.outputPath('create-imported.png'), fullPage: true })
})

test('importing over typed values asks first', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=app')
  await nameField(page).fill('Typed')

  await pick(page, 'signal.rebroid.yaml', definition())
  const dialog = page.getByRole('dialog', { name: 'Replace what you entered?' })
  await expect(dialog).toContainText('signal.rebroid.yaml')
  await page.screenshot({ path: testInfo.outputPath('create-replace.png') })
  await dialog.getByRole('button', { name: 'Keep my values' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(nameField(page)).toHaveValue('Typed')

  await pick(page, 'signal.rebroid.yaml', definition())
  await dialog.getByRole('button', { name: 'Replace' }).click()
  await expect(nameField(page)).toHaveValue('Signal')
})

test('the file APK is selected when the library has it', async ({ page }) => {
  let lookups = 0
  await page.route(
    url => url.pathname === '/api/bff/apks',
    route => {
      lookups += 1
      expect(new URL(route.request().url()).searchParams.get('sha256')).toBe(sha256)
      return route.fulfill({
        json: {
          ok: true,
          requestId: 'preview',
          data: {
            id: '7769ddc9-adcf-44fe-b695-f66b4cc87ffb',
            ownerUserId: null,
            isShared: true,
            originalName: 'Signal-7.21.apk',
            sha256,
            sizeBytes: 1024,
            extractedIconDataUrl: null,
            displayName: null,
            packageName: 'org.thoughtcrime.securesms',
            googlePlayServices: { verdict: 'not_detected', evidence: [], analysisVersion: 1 },
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z'
          }
        }
      })
    }
  )
  await page.goto('/skeleton-contract-test?editor=app')
  await pick(page, 'signal.rebroid.yaml', definition())
  const notice = page.getByRole('status').filter({ hasText: 'Filled from signal.rebroid.yaml' })
  await expect(notice).toContainText('idle timeout, and APK.')
  await expect(notice).not.toContainText('APK not found')
  await expect(page.getByText('Signal-7.21.apk').first()).toBeVisible()
  expect(lookups).toBe(1)
})

test('devices can be exported from their menu and files imported from the inventory', async ({
  page,
  isMobile
}, testInfo) => {
  test.skip(isMobile, 'The gallery menu opens with a right click on desktop.')
  await page.goto('/skeleton-contract-test?editor=device-inventory')
  await page.route('**/api/bff/devices/*/definition', route =>
    route.fulfill({
      body: definition('Checkout terminal'),
      headers: {
        'content-type': 'application/yaml; charset=utf-8',
        'content-disposition': 'attachment; filename="Checkout-terminal.rebroid.yaml"'
      }
    })
  )
  await page.getByRole('link', { name: 'Open Checkout terminal' }).click({ button: 'right' })
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export definition' }).click()
  expect((await download).suggestedFilename()).toBe('Checkout-terminal.rebroid.yaml')
  await expect(page.getByText('Definition exported')).toBeVisible()
  await expect(page.getByText('Your browser saves it as Checkout-terminal.rebroid.yaml.')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('devices-exported.png') })

  await pick(page, 'flow.yaml', 'apiVersion: rebroid.io/automation/v1\nkind: Automation\n')
  await expect(page.getByText('Could not import flow.yaml')).toBeVisible()
  await expect(page.getByText(/This is not a Rebroid device definition/)).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('devices-import-error.png') })
})
