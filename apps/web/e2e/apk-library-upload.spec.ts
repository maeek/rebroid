import { expect, test } from '@playwright/test'
import { hitArea } from './touch-target'

test('APK library has one upload action and confirms the audience before transferring files', async ({
  page,
  isMobile
}) => {
  const transfers: string[] = []
  await page.route('**/api/apks/upload*', async route => {
    transfers.push(new URL(route.request().url()).searchParams.get('destination') ?? 'account')
    await route.fulfill({ json: { id: 'fixture' } })
  })
  await page.route('**/api/bff/apks', route => route.fulfill({ json: [] }))
  await page.goto('/skeleton-contract-test?editor=apk-library-empty')
  const header = page.locator('header')
  const upload = header.getByRole('button', { name: 'Upload APK', exact: true })
  await expect(header.getByRole('button', { name: /upload|publish/i })).toHaveCount(1)
  await expect(upload).toHaveCSS('height', '36px')
  if (isMobile) expect((await hitArea(upload)).height).toBeGreaterThanOrEqual(44)
  expect((await upload.boundingBox())!.y).toBeGreaterThan(
    (await header.getByRole('button', { name: 'Refresh APK library' }).boundingBox())!.y
  )
  await upload.focus()
  await upload.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Upload APK' })
  const choose = dialog.getByRole('button', { name: 'Choose files' })
  await expect(choose).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(upload).toBeFocused()
  await upload.press('Enter')
  const picker = page.waitForEvent('filechooser')
  await choose.press('Enter')
  const files = ['Scanner.apk', 'Inventory.apk'].map(name => ({
    name,
    buffer: Buffer.from('fixture'),
    mimeType: 'application/vnd.android.package-archive'
  }))
  await (await picker).setFiles(files)
  for (const file of files) await expect(dialog.getByText(file.name, { exact: true })).toBeVisible()
  const personal = dialog.getByRole('radio', { name: 'Only me' })
  await expect(personal).toBeChecked()
  await personal.focus()
  await personal.press('ArrowDown')
  await expect(dialog.getByRole('radio', { name: 'All library users' })).toBeChecked()
  expect(transfers).toEqual([])
  await dialog.getByRole('button', { name: 'Upload and share' }).press('Enter')
  await expect(page.getByText('2 of 2 shared')).toBeVisible()
  expect(transfers).toEqual(['library', 'library'])
  await upload.click()
  await expect(personal).toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Upload privately' })).toBeDisabled()
})
