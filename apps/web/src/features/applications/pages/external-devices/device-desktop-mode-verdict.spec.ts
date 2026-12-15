import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { androidVersionLabel, desktopModeVerdict, oneUiVersionLabel } from './device-desktop-mode-verdict'
import type { ExternalDeviceDesktopMode } from '@/shared/contracts/external-device'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'applications.externalDevices' })

const report = (overrides: Partial<ExternalDeviceDesktopMode> = {}): ExternalDeviceDesktopMode => ({
  checkedAt: '2026-12-11T16:40:00.000Z',
  manufacturer: 'samsung',
  model: 'SM-S931B',
  androidRelease: '16',
  sdk: '36',
  oneUi: '80000',
  dexPackages: ['com.sec.android.desktopmode.uiservice'],
  virtualDisplays: true,
  desktopMode: 'samsung-dex',
  attachmentDesktopMode: 'samsung-dex',
  attachmentVirtualDisplays: true,
  recordedDesktopMode: 'samsung-dex',
  recordedVirtualDisplays: true,
  reason: null,
  ...overrides
})

describe('desktopModeVerdict', () => {
  it('confirms DeX when the connection offers it', () => {
    expect(desktopModeVerdict(t, report())).toMatchObject({ tone: 'success', title: 'DeX is available' })
  })

  it('asks to reconnect a connection verified before the check', () => {
    const verdict = desktopModeVerdict(t, report({ attachmentDesktopMode: null, recordedDesktopMode: null }))
    expect(verdict.tone).toBe('warning')
    expect(verdict.description).toMatch(/Disconnect and connect the device again/)
  })

  it('points at the orchestrator when only the broker found DeX', () => {
    const verdict = desktopModeVerdict(t, report({ recordedDesktopMode: null }))
    expect(verdict.tone).toBe('warning')
    expect(verdict.description).toMatch(/Update the orchestrator/)
  })

  it('offers a second display on other phones on Android 10 or later', () => {
    const pixel = {
      manufacturer: 'Google',
      desktopMode: null,
      attachmentDesktopMode: null,
      recordedDesktopMode: null,
      reason: 'Samsung DeX needs a Samsung device.'
    } as const
    expect(desktopModeVerdict(t, report(pixel))).toEqual({
      tone: 'success',
      title: 'A second display is available',
      description: 'Choose Second display above the live screen. Samsung DeX needs a Samsung device.'
    })
    const verdict = desktopModeVerdict(
      t,
      report({ ...pixel, recordedVirtualDisplays: false, attachmentVirtualDisplays: false })
    )
    expect(verdict).toMatchObject({ tone: 'warning', title: 'A second display is supported but not offered yet' })
    expect(verdict.description).toMatch(/Disconnect and connect the device again/)
  })

  it('explains when only the phone screen is available', () => {
    expect(
      desktopModeVerdict(
        t,
        report({
          sdk: '28',
          virtualDisplays: false,
          desktopMode: null,
          attachmentDesktopMode: null,
          recordedDesktopMode: null,
          reason: 'DeX without a monitor needs Android 16 (One UI 8) or later.'
        })
      )
    ).toEqual({
      tone: 'info',
      title: 'Only the phone screen is available',
      description: 'A second display needs Android 10 or later.'
    })
  })
})

describe('oneUiVersionLabel', () => {
  it('reads Samsung version codes', () => {
    expect(oneUiVersionLabel(t, '90000')).toBe('9.0')
    expect(oneUiVersionLabel(t, '80500')).toBe('8.5')
    expect(oneUiVersionLabel(t, '')).toBe('Not reported')
    expect(oneUiVersionLabel(t, 'beta')).toBe('beta')
  })
})

describe('androidVersionLabel', () => {
  it('shows the release with its API level', () => {
    expect(androidVersionLabel(t, { androidRelease: '16', sdk: '36' })).toBe('16 (API 36)')
    expect(androidVersionLabel(t, { androidRelease: '', sdk: '36' })).toBe('API 36')
    expect(androidVersionLabel(t, { androidRelease: '16', sdk: '' })).toBe('16')
    expect(androidVersionLabel(t, { androidRelease: '', sdk: '' })).toBe('Not reported')
  })
})
