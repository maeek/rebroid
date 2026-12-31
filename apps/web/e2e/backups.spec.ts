import { expect, type Page } from '@playwright/test'
import { rowAction } from './row-action'
import { test } from './test'

const GiB = 1024 ** 3
const ok = (data: unknown) => ({ ok: true, data, requestId: 'backups-preview' })
const screenshotDir = process.env.BACKUPS_SCREENSHOT_DIR

const capture = async (page: Page, name: string) => {
  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-${test.info().project.name}.png` })
}

const estimate = {
  estimatedBytes: 7.5 * GiB,
  freeBytes: 120 * GiB,
  fits: true,
  configurationBytes: 0.5 * GiB,
  uploads: { count: 12, sizeBytes: 7 * GiB }
}

const report = {
  backup: {
    fileName: 'rebroid-backup-20261213T091500Z.zip',
    createdAt: '2026-12-13T09:15:00.000Z',
    rebroidVersion: 'v0.8.0',
    options: {
      includeDeviceData: true,
      skipUserFiles: true,
      profiles: 'all',
      deviceIds: null,
      runningDevices: 'stop',
      includeApks: true,
      includeExternalAdbKey: false
    },
    passphraseProtected: true,
    encrypted: false
  },
  devices: [{ id: 'pixel', name: 'Pixel 8', dataIncluded: true }],
  externalDevices: [],
  containers: [{ id: 'browser', name: 'Browser' }],
  counts: { accounts: 4, workflows: 12, virtualMachineHosts: 1, containerTemplates: 2, remoteDesktops: 3 },
  onlyHere: [{ id: 'scratch', name: 'Scratch device', kind: 'android' }],
  runningMachines: [
    { kind: 'android', id: 'pixel', name: 'Pixel 8', losesFiles: false },
    { kind: 'container-workspace', id: 'browser', name: 'Browser', losesFiles: true }
  ],
  space: {
    stagingBytes: 50_000_000,
    backupsFreeBytes: 120 * GiB,
    restoredVolumeBytes: 3 * GiB,
    currentDeviceDataBytes: 4 * GiB,
    volumesFreeBytes: 80 * GiB,
    uploadBytes: 0,
    uploadsFreeBytes: 120 * GiB,
    preRestoreCopyBytes: 30_000_000,
    fitsKeepingCurrentDeviceData: true,
    fitsDiscardingCurrentDeviceData: true
  },
  warnings: { apiTokens: 2, imagesToRebuild: [], skippedDevices: [], reattachDevices: [] }
}

const preflightId = '00000000-0000-4000-8000-0000000000d1'

const openBackups = async (page: Page, state: string) => {
  await page.goto(`/skeleton-contract-test?editor=backups-${state}`)
  await expect(page.getByRole('heading', { name: 'Backups', exact: true })).toBeVisible()
}

test('the create dialog says what the backup holds and where it goes', async ({ page }) => {
  await page.route('**/api/bff/backups/estimate', route => route.fulfill({ json: ok(estimate) }))
  await openBackups(page, 'list')
  await page.getByRole('button', { name: 'Create backup' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create backup' })
  await expect(dialog.getByText(/saved in the backups directory on the host, ready to download/)).toBeVisible()
  await expect(dialog.getByText(/^Holds accounts, groups, API tokens, settings/)).toBeVisible()
  await expect(dialog.getByRole('switch', { name: /^Uploaded files/ })).toBeChecked()
  await expect(dialog.getByText(/^12 files, 7\.00 GB/)).toBeVisible()
  await expect(dialog.getByText(/Estimated size 7\.50 GB/)).toBeVisible()
  await capture(page, 'create-dialog')
})

test('the passphrase is optional and its errors keep both fields level', async ({ page }) => {
  await page.route('**/api/bff/backups/estimate', route => route.fulfill({ json: ok(estimate) }))
  await openBackups(page, 'list')
  await page.getByRole('button', { name: 'Create backup' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create backup' })
  await expect(dialog.getByText('No passphrase: keep the backup file private')).toBeVisible()
  await expect(dialog.getByText(/anyone who has the backup can access its keys/)).toBeVisible()
  await capture(page, 'create-dialog-no-passphrase')

  const passphrase = dialog.getByRole('textbox', { name: 'Passphrase', exact: true })
  const confirmation = dialog.getByRole('textbox', { name: 'Confirm passphrase', exact: true })
  await passphrase.fill('too short')
  await dialog.getByRole('button', { name: 'Create backup' }).click()
  await expect(dialog.getByText('Use at least 12 characters.')).toBeVisible()
  await expect(dialog.getByText('The passphrase protects the keys only.')).toBeVisible()
  const [first, second] = await Promise.all([passphrase.boundingBox(), confirmation.boundingBox()])
  // Side by side on wide screens, stacked on phones.
  if (first && second && first.x !== second.x) expect(first.y).toBe(second.y)
  await capture(page, 'create-dialog-short-passphrase')
})

test('a backup without a passphrase is marked and restores without one', async ({ page }) => {
  const fileName = 'rebroid-backup-20261212T180000Z.zip'
  let started: unknown = null
  await page.route('**/api/bff/backups/restore/preflights', route => {
    started = route.request().postDataJSON()
    return route.fulfill({ json: ok({ id: preflightId, status: 'running', fileName }) })
  })
  await page.route(`**/api/bff/backups/restore/preflights/${preflightId}`, route =>
    route.fulfill({
      json: ok({
        id: preflightId,
        status: 'passed',
        fileName,
        report: { ...report, backup: { ...report.backup, fileName, passphraseProtected: false } }
      })
    })
  )
  await openBackups(page, 'list')
  const row = page.getByRole('row').filter({ has: page.getByText(fileName, { exact: true }) })
  await expect(row.getByText(/No passphrase/)).toBeVisible()
  await row.hover()
  await row.getByRole('button', { name: 'Open row actions' }).click()
  await rowAction(page, 'Restore').click()
  const dialog = page.getByRole('dialog', { name: /Restore backup/ })
  await expect(dialog.getByText(/This backup has no passphrase/)).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Passphrase', exact: true })).toHaveCount(0)
  await capture(page, 'restore-no-passphrase')
  await dialog.getByRole('button', { name: 'Check backup' }).click()
  await expect(dialog.getByText('None, the keys are not protected')).toBeVisible({ timeout: 10_000 })
  expect(started).toEqual({ fileName, passphrase: '' })
  await capture(page, 'restore-report-no-passphrase')
})

test('a failed estimate explains itself instead of blocking the dialog', async ({ page }) => {
  await page.route('**/api/bff/backups/estimate', route =>
    route.fulfill({
      status: 500,
      json: {
        ok: false,
        requestId: 'backups-preview',
        error: {
          code: 'upstream_error',
          message: 'Rebroid could not measure the data to back up. Check the server logs.',
          requestId: 'backups-preview'
        }
      }
    })
  )
  await openBackups(page, 'list')
  await page.getByRole('button', { name: 'Create backup' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create backup' })
  await expect(dialog.getByText('Could not estimate the backup size')).toBeVisible()
  await expect(dialog.getByText(/could not measure the data to back up\. Check the server logs\./)).toBeVisible()
  await expect(dialog.getByText(/Rebroid checks the free space again when the backup starts/)).toBeVisible()
  await expect(dialog.getByText('Estimating the backup size…')).toHaveCount(0)
  await capture(page, 'estimate-failed')
})

test('a running backup shows its progress in its row, then becomes the new file', async ({ page, isMobile }) => {
  let polls = 0
  const job = (done: boolean) => {
    const now = Date.now()
    return {
      id: '00000000-0000-4000-8000-0000000000b1',
      status: done ? 'completed' : 'running',
      phase: done ? 'done' : 'volumes',
      bytesWritten: done ? 6.4 * GiB : 2.5 * GiB,
      estimatedBytes: 7.5 * GiB,
      fileName: 'rebroid-backup-20261213T101500Z.zip',
      error: null,
      options: report.backup.options,
      skippedDevices: [],
      stoppedDeviceIds: ['pixel'],
      devicesNotRestarted: [],
      createdAt: new Date(now - 300_000).toISOString(),
      startedAt: new Date(now - 300_000).toISOString(),
      completedAt: done ? new Date(now).toISOString() : null,
      ownerLabel: 'Admin'
    }
  }
  await page.route('**/api/bff/backups/jobs/*', async route => {
    polls += 1
    await route.fulfill({ json: ok(job(polls > 1)) })
  })
  const fileName = 'rebroid-backup-20261213T101500Z.zip'
  const file = {
    fileName,
    sizeBytes: 6.4 * GiB,
    modifiedAt: new Date().toISOString(),
    manifest: {
      ...report.backup,
      fileName,
      deviceCount: 1,
      volumeCount: 1,
      apkCount: 0,
      buildFileCount: 0,
      definitionCount: 0,
      definitionGapCount: 0,
      skippedDevices: []
    },
    newerVersion: null
  }
  await page.route('**/api/bff/backups', route =>
    route.fulfill({ json: ok({ files: [file], jobs: [job(true)], restoreResult: null }) })
  )
  await openBackups(page, 'running')
  const running = page.getByRole('row', { name: /Creating backup/ })
  await expect(running.getByRole('progressbar', { name: 'Backup progress' })).toBeVisible()
  await expect(running.getByText(/Copying device data · .* of up to .* written · about \d+ min left/)).toBeVisible()
  await expect(running.getByText(/1 device stopped until it ends/)).toBeVisible()
  await expect(page.getByText('Backup in progress')).toHaveCount(0)
  await capture(page, 'running')
  const created = page.getByRole('row', { name: new RegExp(fileName.replaceAll('.', '\\.')) })
  await expect(created.getByText('New')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole('row', { name: /Creating backup/ })).toHaveCount(0)
  await expect(page.getByText('Backup created')).toHaveCount(0)
  if (!isMobile) {
    await expect(created.getByRole('link', { name: `Download ${fileName}` })).toHaveAttribute(
      'href',
      `/backups/transfer/files/${fileName}`
    )
  } else {
    // The compact layout hides the quick download link, so the download lives in the row actions.
    await created.getByRole('button', { name: 'Open row actions' }).click()
    await expect(rowAction(page, 'Download')).toBeVisible()
    await page.keyboard.press('Escape')
  }
  await capture(page, 'completed')
})

test('a restore check shows its progress, then the report and the confirmation', async ({ page }) => {
  let polls = 0
  await page.route('**/api/bff/backups/restore/preflights', route =>
    route.fulfill({ json: ok({ id: preflightId, status: 'running', fileName: report.backup.fileName }) })
  )
  await page.route(`**/api/bff/backups/restore/preflights/${preflightId}`, route => {
    polls += 1
    return route.fulfill({
      json: ok(
        polls < 3
          ? {
              id: preflightId,
              status: 'running',
              fileName: report.backup.fileName,
              progress: { phase: 'verifying', bytesVerified: 2 * GiB, totalBytes: 6 * GiB }
            }
          : { id: preflightId, status: 'passed', fileName: report.backup.fileName, report }
      )
    })
  })
  await openBackups(page, 'list')
  const row = page.getByRole('row').filter({ has: page.getByText(report.backup.fileName, { exact: true }) })
  await row.hover()
  await row.getByRole('button', { name: 'Open row actions' }).click()
  await rowAction(page, 'Restore').click()
  const dialog = page.getByRole('dialog', { name: /Restore backup/ })
  await dialog.getByRole('textbox', { name: /^Passphrase/ }).fill('correct horse battery')
  await dialog.getByRole('button', { name: 'Check backup' }).click()
  await expect(dialog.getByText(/Checking every file in the backup · 33%/)).toBeVisible()
  await expect(dialog.getByText('2 GB of 6 GB checked')).toBeVisible()
  await capture(page, 'restore-checking')
  await expect(dialog.getByText('Scratch device')).toBeVisible({ timeout: 10_000 })
  await capture(page, 'restore-report')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(
    page.getByRole('dialog', { name: /Confirm restore/ }).getByText(/everyone will be signed out/)
  ).toBeVisible()
  await capture(page, 'restore-confirm')
})

test('the first setup offers a restore for a moved instance', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=backups-setup')
  await expect(page.getByRole('heading', { name: 'Moving from another server?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose backup' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Start without a backup' })).toBeVisible()
  await capture(page, 'setup')
})

for (const state of ['empty', 'failed', 'restored']) {
  test(`the ${state} state says what to do next`, async ({ page }) => {
    await openBackups(page, state)
    if (state === 'empty') await expect(page.getByText('No backups yet')).toBeVisible()
    if (state === 'failed') {
      // The failed job shows as a grid row and as a notice with its own dismiss button.
      await expect(page.getByRole('table').getByText('Backup failed')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Dismiss', exact: true })).toBeVisible()
    }
    if (state === 'restored') await expect(page.getByText('Backup restored with warnings')).toBeVisible()
    await capture(page, state)
  })
}
