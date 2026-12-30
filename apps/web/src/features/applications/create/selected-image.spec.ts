import { describe, expect, it } from 'vitest'
import { describeSelectedImage, googlePlayFit } from './selected-image'
import type { UploadedApk } from '@/shared/contracts/application'

const image = 'redroid/redroid:13.0.0'
const apk = (verdict: UploadedApk['googlePlayServices']['verdict']) =>
  ({ googlePlayServices: { verdict } }) as UploadedApk

describe('describeSelectedImage', () => {
  it('takes what the server says about the default image, and only about that one', () => {
    const playServices = { image, includesGooglePlay: true }
    expect(describeSelectedImage([], image, { image, playServices }).includesGooglePlay).toBe(true)
    expect(describeSelectedImage([], 'other:1', { image, playServices }).includesGooglePlay).toBeNull()
    // The default changed after the server looked into it.
    expect(
      describeSelectedImage([], image, { image, playServices: { ...playServices, image: 'old:1' } }).includesGooglePlay
    ).toBeNull()
  })
})

describe('googlePlayFit', () => {
  it.each([
    ['required', true, false, { status: 'included', showGuidance: false }],
    ['likely', false, false, { status: 'missing', showGuidance: true }],
    ['required', null, false, { status: 'unconfirmed', showGuidance: true }],
    // Says nothing about Google Play services before the image is known.
    ['required', null, true, { status: 'not-needed', showGuidance: false }],
    ['not-detected', true, false, { status: 'not-needed', showGuidance: false }],
    ['not-detected', false, false, { status: 'not-needed', showGuidance: true }]
  ] as const)('fits an APK that is %s to an image with %s', (verdict, includes, unread, expected) => {
    expect(googlePlayFit(apk(verdict as never), includes, unread)).toEqual(expected)
  })

  it('has nothing to say without an APK', () => {
    expect(googlePlayFit(null, false, false)).toEqual({ status: 'not-needed', showGuidance: false })
  })
})
