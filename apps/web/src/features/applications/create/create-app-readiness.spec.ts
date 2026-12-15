import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { getCreateAppReadiness as getReadiness, type CreateAppReadinessInput } from './create-app-readiness'

const translator = (locale: 'en' | 'pl') =>
  createTranslator({ locale, messages: loadMessages(locale), namespace: 'applications.create.readiness' })
const getCreateAppReadiness = (input: CreateAppReadinessInput) => getReadiness(translator('en'), input)

const base: CreateAppReadinessInput = {
  name: 'Shop',
  nameValid: true,
  apk: { name: null, uploadingName: null },
  googlePlay: 'not-needed',
  iconPending: false,
  needsInternetPermission: false,
  invalidFieldCount: 0
}

describe('create app readiness', () => {
  it('is ready with only a name and lists the APK as optional', () => {
    const readiness = getCreateAppReadiness(base)
    expect(readiness).toMatchObject({ ready: true, nextStep: 'Ready to create' })
    expect(readiness.items.map(item => [item.id, item.tone])).toEqual([
      ['name', 'done'],
      ['apk', 'optional']
    ])
  })

  it('names the most important missing step first', () => {
    expect(getCreateAppReadiness({ ...base, name: 'A', nameValid: false, invalidFieldCount: 2 }).nextStep).toBe(
      'Add a name'
    )
    expect(getCreateAppReadiness({ ...base, invalidFieldCount: 1 }).nextStep).toBe('Fix 1 highlighted field')
    expect(getCreateAppReadiness({ ...base, nameValid: false, needsInternetPermission: true }).nextStep).toBe(
      'Needs internet access'
    )
  })

  it('waits for uploads and keeps Google Play gaps as warnings that do not block', () => {
    const uploading = getCreateAppReadiness({ ...base, apk: { name: null, uploadingName: 'shop.apk' } })
    expect(uploading).toMatchObject({ ready: false, nextStep: 'Uploading the APK…' })

    const missing = getCreateAppReadiness({
      ...base,
      apk: { name: 'shop.apk', uploadingName: null },
      googlePlay: 'missing'
    })
    expect(missing.ready).toBe(true)
    expect(missing.items.find(item => item.id === 'google-play')).toMatchObject({ tone: 'warning' })
  })

  it('counts highlighted fields with the Polish plural forms', () => {
    const nextStep = (invalidFieldCount: number) =>
      getReadiness(translator('pl'), { ...base, invalidFieldCount }).nextStep
    expect(nextStep(1)).toBe('Popraw 1 zaznaczone pole')
    expect(nextStep(3)).toBe('Popraw 3 zaznaczone pola')
    expect(nextStep(5)).toBe('Popraw 5 zaznaczonych pól')
  })
})
