import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RestoreBackupDialog } from './restore-backup-dialog'
import type { RestoreApi } from './model/restore-api'
import type { RestorePreflight, RestorePreflightReport } from '@/shared/contracts/backups'

const fileName = 'rebroid-backup-20261212T100000Z.zip'
const GiB = 1024 ** 3
const id = '00000000-0000-4000-8000-000000000001'

const report: RestorePreflightReport = {
  backup: {
    fileName,
    createdAt: '2026-12-12T10:00:00.000Z',
    rebroidVersion: 'v0.8.0',
    options: {
      includeDeviceData: true,
      skipUserFiles: true,
      profiles: 'all',
      deviceIds: null,
      runningDevices: 'skip',
      includeApks: true,
      includeExternalAdbKey: false
    },
    passphraseProtected: true,
    encrypted: false
  },
  devices: [{ id: 'pixel', name: 'Pixel', dataIncluded: true }],
  externalDevices: [],
  containers: [{ id: 'browser', name: 'Browser' }],
  counts: { accounts: 4, workflows: 12, virtualMachineHosts: 0, containerTemplates: 2, remoteDesktops: 0 },
  onlyHere: [{ id: 'tablet', name: 'Tablet', kind: 'android' }],
  runningMachines: [
    { kind: 'android', id: 'phone', name: 'Phone', losesFiles: false },
    { kind: 'container-workspace', id: 'desk', name: 'Desk', losesFiles: true }
  ],
  space: {
    stagingBytes: 1_000_000,
    backupsFreeBytes: 50_000_000_000,
    restoredVolumeBytes: 2 * GiB,
    currentDeviceDataBytes: 3 * GiB,
    volumesFreeBytes: 10 * GiB,
    uploadBytes: 0,
    uploadsFreeBytes: 50_000_000_000,
    preRestoreCopyBytes: 0,
    fitsKeepingCurrentDeviceData: true,
    fitsDiscardingCurrentDeviceData: true
  },
  warnings: { apiTokens: 2, imagesToRebuild: [], skippedDevices: [], reattachDevices: [] }
}

const running: RestorePreflight = { id, status: 'running', fileName }
const passed: RestorePreflight = { id, status: 'passed', fileName, report }

const fakeApi = (overrides: Partial<RestoreApi> = {}): RestoreApi => ({
  startPreflight: vi.fn().mockResolvedValue(running),
  getPreflight: vi.fn().mockResolvedValue(passed),
  requestRestore: vi.fn().mockResolvedValue({ state: 'quiescing' }),
  observe: vi.fn(),
  ...overrides
})

const renderDialog = (
  api: RestoreApi,
  { passphraseProtected }: { passphraseProtected?: boolean } = { passphraseProtected: true }
) => {
  const onRestoreStarted = vi.fn()
  render(
    <RestoreBackupDialog
      open
      fileName={fileName}
      passphraseProtected={passphraseProtected}
      api={api}
      pollIntervalMs={1}
      onOpenChange={vi.fn()}
      onRestoreStarted={onRestoreStarted}
    />
  )
  return { onRestoreStarted }
}

const field = (label: RegExp) => screen.getByLabelText(label, { selector: 'input' })

const checkBackup = async (passphrase = 'correct horse battery') => {
  fireEvent.change(field(/^Passphrase/), { target: { value: passphrase } })
  fireEvent.click(screen.getByRole('button', { name: 'Check backup' }))
}

describe('RestoreBackupDialog', () => {
  it('checks a backup without a passphrase without asking for one', async () => {
    const api = fakeApi()
    renderDialog(api, { passphraseProtected: false })

    expect(screen.queryByLabelText(/^Passphrase/, { selector: 'input' })).not.toBeInTheDocument()
    expect(screen.getByText(/This backup has no passphrase/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Check backup' }))

    await waitFor(() => expect(api.startPreflight).toHaveBeenCalledWith({ fileName, passphrase: '' }))
  })

  it('requires the passphrase of a protected backup', () => {
    renderDialog(fakeApi())
    expect(screen.getByRole('button', { name: 'Check backup' })).toBeDisabled()
  })

  it('lets an unknown backup be checked without a passphrase and asks for one when it needs it', async () => {
    const api = fakeApi({
      getPreflight: vi.fn().mockResolvedValue({
        id,
        status: 'failed',
        fileName,
        error: { code: 'passphrase_required', message: 'Needs it.' }
      })
    })
    renderDialog(api, {})

    fireEvent.click(screen.getByRole('button', { name: 'Check backup' }))

    expect(await screen.findByText(/Enter it and check again/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check backup' })).toBeDisabled()
  })

  it('shows how far a running check got and that nothing changes yet', async () => {
    const api = fakeApi({
      getPreflight: vi.fn().mockResolvedValue({
        ...running,
        progress: { phase: 'verifying', bytesVerified: GiB, totalBytes: 4 * GiB }
      } satisfies RestorePreflight)
    })
    renderDialog(api)

    await checkBackup()

    expect(await screen.findByText(/Checking every file in the backup · 25%/)).toBeInTheDocument()
    expect(screen.getByText(/1 GB of 4 GB checked/)).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Check progress' })).toHaveAttribute('aria-valuenow', '25')
    expect(screen.getByText(/Your current installation is unchanged until you confirm/)).toBeInTheDocument()
  })

  it('checks the backup, shows what the restore changes, then restores after re-verification', async () => {
    const api = fakeApi()
    const { onRestoreStarted } = renderDialog(api)

    await checkBackup()
    expect(api.startPreflight).toHaveBeenCalledWith({ fileName, passphrase: 'correct horse battery' })
    expect(await screen.findByText('v0.8.0')).toBeInTheDocument()
    expect(screen.getByText('1 · Pixel')).toBeInTheDocument()
    expect(screen.getByText('1 · Browser')).toBeInTheDocument()
    expect(screen.getByText('Workflows')).toBeInTheDocument()
    expect(screen.getAllByRole('definition').map(part => part.textContent)).toContain('12')
    expect(screen.queryByText('Remote desktops')).toBeNull()
    expect(screen.getByText('Tablet')).toBeInTheDocument()
    const machines = screen.getAllByRole('listitem').map(machine => machine.textContent)
    expect(machines).toContain('Phone')
    expect(machines).toContain('Desk · loses the files it has now')
    expect(screen.getByText(/2 API tokens/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const keep = screen.getByRole('switch', { name: /^Keep current device data/ })
    expect(keep).toBeChecked()
    expect(
      screen.getByText(/the restore needs at least 5\.00 GB of 10\.00 GB free for device data/)
    ).toBeInTheDocument()

    const restore = screen.getByRole('button', { name: 'Restore backup' })
    fireEvent.change(field(/^Your password/), { target: { value: 'admin password' } })
    expect(restore).toBeDisabled()
    fireEvent.change(field(/^Confirmation text/), { target: { value: 'RESTORE' } })
    fireEvent.click(restore)

    await waitFor(() => expect(onRestoreStarted).toHaveBeenCalled())
    expect(api.requestRestore).toHaveBeenCalledWith({
      preflightId: id,
      keepCurrentDeviceData: true,
      password: 'admin password',
      confirmation: 'RESTORE'
    })
  })

  it('asks nothing about device data for a backup without any, and names what starts without files', async () => {
    const without: RestorePreflight = {
      ...passed,
      report: {
        ...report,
        devices: [{ id: 'pixel', name: 'Pixel', dataIncluded: false }],
        space: { ...report.space, restoredVolumeBytes: 0, currentDeviceDataBytes: 0 },
        warnings: { ...report.warnings, startsEmpty: [{ kind: 'android', id: 'pixel', name: 'Pixel' }] }
      }
    }
    const api = fakeApi({ getPreflight: vi.fn().mockResolvedValue(without) })
    const { onRestoreStarted } = renderDialog(api)
    await checkBackup()

    expect(await screen.findByText(/^Pixel starts without its files/)).toBeInTheDocument()
    expect(screen.queryByText(/without device data/)).toBeNull()
    expect(screen.queryByText(/Device data in the backup/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByText('Device data cannot be rolled back')).toBeNull()

    fireEvent.change(field(/^Your password/), { target: { value: 'admin password' } })
    fireEvent.change(field(/^Confirmation text/), { target: { value: 'RESTORE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore backup' }))
    await waitFor(() => expect(onRestoreStarted).toHaveBeenCalled())
    expect(api.requestRestore).toHaveBeenCalledWith(expect.objectContaining({ keepCurrentDeviceData: true }))
  })

  it.each([
    ['Encrypts the backup', { passphraseProtected: true, encrypted: true }],
    ['Encrypts the keys only', { passphraseProtected: true, encrypted: false }],
    ['None, the backup is not encrypted', { passphraseProtected: false, encrypted: false }]
  ])('says of the passphrase: %s', async (text, passphrase) => {
    renderDialog(
      fakeApi({
        getPreflight: vi
          .fn()
          .mockResolvedValue({ ...passed, report: { ...report, backup: { ...report.backup, ...passphrase } } })
      })
    )
    await checkBackup()
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('warns before restoring that routed devices need their gateway container on this host', async () => {
    const routed: RestorePreflight = {
      ...passed,
      report: {
        ...report,
        warnings: {
          ...report.warnings,
          egressRoutes: [{ deviceId: 'd', name: 'Signal', gatewayName: 'Netherlands', containerName: 'gluetun-nl' }]
        }
      }
    }
    renderDialog(fakeApi({ getPreflight: vi.fn().mockResolvedValue(routed) }))
    await checkBackup()
    expect(
      await screen.findByText(
        'Signal will stay on egress gateway Netherlands and has no internet until container gluetun-nl runs on this host.'
      )
    ).toBeInTheDocument()
  })

  it('names the hosts whose agent may need a new command, before restoring', async () => {
    const withAgents: RestorePreflight = {
      ...passed,
      report: { ...report, warnings: { ...report.warnings, agentHosts: [{ id: 'lab-1', name: 'Lab server' }] } }
    }
    renderDialog(fakeApi({ getPreflight: vi.fn().mockResolvedValue(withAgents) }))
    await checkBackup()
    expect(
      await screen.findByText(
        'Host Lab server returns with the agent it had at the time of the backup. An agent enrolled later needs a new command.'
      )
    ).toBeVisible()
  })

  it('says before restoring that this server lacks the GPU of the backup', async () => {
    const otherGpu: RestorePreflight = {
      ...passed,
      report: { ...report, warnings: { ...report.warnings, missingRenderDevice: '/dev/dri/renderD129' } }
    }
    renderDialog(fakeApi({ getPreflight: vi.fn().mockResolvedValue(otherGpu) }))
    await checkBackup()
    expect(await screen.findByText(/renderD129/)).toBeVisible()
  })

  it('asks for the passphrase again when it is wrong', async () => {
    const api = fakeApi({
      getPreflight: vi.fn().mockResolvedValue({
        id,
        status: 'failed',
        fileName,
        error: { code: 'wrong_passphrase', message: 'tag mismatch' }
      })
    })
    renderDialog(api)
    await checkBackup()

    expect(await screen.findByText('The passphrase does not open this backup. Check it and try again.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Check backup' })).toBeEnabled()
  })

  it('warns that discarding current device data cannot be rolled back, and refuses an option that will not fit', async () => {
    const api = fakeApi({
      getPreflight: vi.fn().mockResolvedValue({
        ...passed,
        report: { ...report, space: { ...report.space, fitsKeepingCurrentDeviceData: false } }
      })
    })
    renderDialog(api)
    await checkBackup()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))

    const keep = screen.getByRole('switch', { name: /^Keep current device data/ })
    expect(keep).not.toBeChecked()
    expect(screen.getByText('Device data cannot be rolled back')).toBeInTheDocument()

    fireEvent.click(keep)
    expect(screen.getByText('Not enough space')).toBeInTheDocument()
    fireEvent.change(field(/^Your password/), { target: { value: 'admin password' } })
    fireEvent.change(field(/^Confirmation text/), { target: { value: 'RESTORE' } })
    expect(screen.getByRole('button', { name: 'Restore backup' })).toBeDisabled()
  })

  it('says when the files the restore copies do not fit, whatever happens to device data', async () => {
    const api = fakeApi({
      getPreflight: vi.fn().mockResolvedValue({
        ...passed,
        report: {
          ...report,
          space: {
            ...report.space,
            uploadBytes: 3 * GiB,
            uploadsFreeBytes: GiB,
            fitsKeepingCurrentDeviceData: false,
            fitsDiscardingCurrentDeviceData: false
          }
        }
      })
    })
    renderDialog(api)
    await checkBackup()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))

    expect(screen.getByText('Not enough space')).toBeInTheDocument()
    expect(screen.getByText(/uploaded files \(3\.00 GB\)/)).toBeInTheDocument()
    expect(screen.getByText(/needs at least/)).toBeInTheDocument()
  })

  it('keeps the confirmation open and shows why the restore did not start', async () => {
    const api = fakeApi({ requestRestore: vi.fn().mockRejectedValue(new Error('Password is incorrect.')) })
    const { onRestoreStarted } = renderDialog(api)
    await checkBackup()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    fireEvent.change(field(/^Your password/), { target: { value: 'wrong' } })
    fireEvent.change(field(/^Confirmation text/), { target: { value: 'RESTORE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore backup' }))

    expect(await screen.findByText('Password is incorrect.')).toBeInTheDocument()
    expect(onRestoreStarted).not.toHaveBeenCalled()
  })
})
