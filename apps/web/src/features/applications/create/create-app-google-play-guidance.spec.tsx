import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CreateAppGooglePlayGuidance } from './create-app-google-play-guidance'
import type { UploadedApk } from '@/shared/contracts/application'
import type { PlatformImage } from '@/shared/contracts/platform'

const image = (id: string, gmsMode: 'none' | 'gapps'): PlatformImage => ({
  id,
  shortId: id,
  repoTags: [`local/${id}:14`],
  repoDigests: [],
  sizeBytes: 1,
  sharedSizeBytes: 0,
  virtualSizeBytes: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  labels: {},
  managed: true,
  containers: 0,
  runtimeMetadataSource: 'stored',
  runtimeMetadata: {
    runtimeKind: 'redroid',
    androidVersion: '14',
    architecture: 'amd64',
    gmsMode,
    signatureSpoofing: 'not_applicable'
  }
})

const uploadedApk = {
  id: 'apk-1',
  googlePlayServices: {
    verdict: 'required',
    evidence: ['manifest_gms_version'],
    analysisVersion: 1
  }
} as UploadedApk

describe('CreateAppGooglePlayGuidance', () => {
  it('links an image builder to a Google Play build for this APK when no image includes it', () => {
    render(
      <CreateAppGooglePlayGuidance
        uploadedApk={uploadedApk}
        images={[image('base', 'none')]}
        selectedImage='local/base:14'
        imageIncludesGooglePlay={false}
        canChangeImage
        canBuildImages
        onUseImage={vi.fn()}
      />
    )

    expect(screen.getByRole('link', { name: 'Build Google Play image' })).toHaveAttribute(
      'href',
      '/admin/docker/images/build?apk=apk-1'
    )
    expect(screen.queryByRole('button', { name: 'Use recommended image' })).toBeNull()
  })
})
