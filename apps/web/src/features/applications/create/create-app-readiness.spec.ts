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
})
