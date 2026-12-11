import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DeviceApkRow } from './device-apk-row'

vi.mock('@/features/applications/apks/saved-apk-picker', () => ({ SavedApkPicker: () => null }))

const mb = 1024 * 1024

it('shows bytes sent, the send rate and time left while an APK uploads', () => {
  render(
    <DeviceApkRow
      uploadedApk={null}
      pendingApkName='app.apk'
      isUploadingApk
      apkUploadProgress={28}
      apkUploadTransfer={{ loadedBytes: 12.4 * mb, totalBytes: 44.1 * mb, bytesPerSecond: 1.6 * mb }}
      onApkSelect={() => undefined}
      onSavedApkSelect={() => undefined}
      uploadDisabled={false}
      disabled={false}
    />
  )

  expect(screen.getByText('Uploading 28% · 12.4 of 44.1 MB · 1.6 MB/s · 20 s left')).toBeInTheDocument()
})
