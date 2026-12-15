import type { useTranslations } from 'next-intl'

export type CreateAppReadinessTone = 'done' | 'todo' | 'working' | 'warning' | 'blocked' | 'optional'

type CreateAppReadinessItem = {
  id: 'name' | 'apk' | 'google-play' | 'icon' | 'internet' | 'fields'
  tone: CreateAppReadinessTone
  label: string
  detail?: string
}

export type CreateAppReadinessInput = {
  name: string
  nameValid: boolean
  apk: { name: string | null; uploadingName: string | null }
  /** Only meaningful with an APK that needs Google Play services. */
  googlePlay: 'not-needed' | 'included' | 'missing' | 'unconfirmed'
  iconPending: boolean
  needsInternetPermission: boolean
  invalidFieldCount: number
}

export type CreateAppReadiness = {
  ready: boolean
  /** The one thing to do next, short enough for the phone bar. */
  nextStep: string
  /** The same step as a sentence, shown under the Create button. */
  hint: string
  items: CreateAppReadinessItem[]
}

export type CreateAppReadinessTranslator = ReturnType<typeof useTranslations<'applications.create.readiness'>>

type NextStep = 'ready' | 'needsInternet' | 'addName' | 'fixFields' | 'uploading' | 'preparingIcon'

/** Decides what still stands between the draft and Create, in the order the user should handle it. */
export const getCreateAppReadiness = (
  t: CreateAppReadinessTranslator,
  input: CreateAppReadinessInput
): CreateAppReadiness => {
  const items: CreateAppReadinessItem[] = []
  const name = input.name.trim()
  const count = input.invalidFieldCount

  items.push(
    input.nameValid
      ? { id: 'name', tone: 'done', label: t('name'), detail: name }
      : { id: 'name', tone: 'todo', label: t('addName'), detail: t('required') }
  )

  if (input.apk.uploadingName) {
    items.push({ id: 'apk', tone: 'working', label: t('apkUploading'), detail: input.apk.uploadingName })
  } else if (input.apk.name) {
    items.push({ id: 'apk', tone: 'done', label: t('installs'), detail: input.apk.name })
  } else {
    items.push({ id: 'apk', tone: 'optional', label: t('noApk'), detail: t('noApkDetail') })
  }

  if (input.apk.name && !input.apk.uploadingName) {
    if (input.googlePlay === 'included') {
      items.push({ id: 'google-play', tone: 'done', label: t('googlePlayIncluded') })
    } else if (input.googlePlay === 'missing') {
      items.push({ id: 'google-play', tone: 'warning', label: t('googlePlayMissing'), detail: t('googlePlayNeeded') })
    } else if (input.googlePlay === 'unconfirmed') {
      items.push({
        id: 'google-play',
        tone: 'warning',
        label: t('googlePlayUnconfirmed'),
        detail: t('googlePlayNeeded')
      })
    }
  }

  if (input.iconPending) items.push({ id: 'icon', tone: 'working', label: t('preparingIcon') })

  if (input.needsInternetPermission) {
    items.push({ id: 'internet', tone: 'blocked', label: t('internetNeeded'), detail: t('askAdministrator') })
  }

  if (count > 0) items.push({ id: 'fields', tone: 'blocked', label: t('fixFields', { count }) })

  let step: NextStep = 'ready'
  if (input.needsInternetPermission) step = 'needsInternet'
  else if (!input.nameValid) step = 'addName'
  else if (count > 0) step = 'fixFields'
  else if (input.apk.uploadingName) step = 'uploading'
  else if (input.iconPending) step = 'preparingIcon'

  return {
    ready: step === 'ready',
    nextStep: t(`next.${step}`, { count }),
    hint: t(`hint.${step}`, { count }),
    items
  }
}
