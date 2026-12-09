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

const fieldCount = (count: number) => (count === 1 ? '1 highlighted field' : `${count} highlighted fields`)

/** Decides what still stands between the draft and Create, in the order the user should handle it. */
export const getCreateAppReadiness = (input: CreateAppReadinessInput): CreateAppReadiness => {
  const items: CreateAppReadinessItem[] = []
  const name = input.name.trim()

  items.push(
    input.nameValid
      ? { id: 'name', tone: 'done', label: 'Name', detail: name }
      : { id: 'name', tone: 'todo', label: 'Add a name', detail: 'required' }
  )

  if (input.apk.uploadingName) {
    items.push({ id: 'apk', tone: 'working', label: 'APK is uploading', detail: input.apk.uploadingName })
  } else if (input.apk.name) {
    items.push({ id: 'apk', tone: 'done', label: 'Installs', detail: input.apk.name })
  } else {
    items.push({ id: 'apk', tone: 'optional', label: 'No APK', detail: 'optional, install apps later' })
  }

  if (input.apk.name && !input.apk.uploadingName) {
    if (input.googlePlay === 'included') {
      items.push({ id: 'google-play', tone: 'done', label: 'Image includes Google Play services' })
    } else if (input.googlePlay === 'missing') {
      items.push({
        id: 'google-play',
        tone: 'warning',
        label: 'Image lacks Google Play services',
        detail: 'the APK needs them'
      })
    } else if (input.googlePlay === 'unconfirmed') {
      items.push({
        id: 'google-play',
        tone: 'warning',
        label: 'Google Play services unconfirmed',
        detail: 'the APK needs them'
      })
    }
  }

  if (input.iconPending) items.push({ id: 'icon', tone: 'working', label: 'Preparing the icon' })

  if (input.needsInternetPermission) {
    items.push({
      id: 'internet',
      tone: 'blocked',
      label: 'Internet access needed',
      detail: 'ask an administrator'
    })
  }

  if (input.invalidFieldCount > 0) {
    items.push({ id: 'fields', tone: 'blocked', label: `Fix ${fieldCount(input.invalidFieldCount)}` })
  }

  let nextStep = 'Ready to create'
  let hint = 'Ready to create'
  if (input.needsInternetPermission) {
    nextStep = 'Needs internet access'
    hint = 'Ask an administrator for internet access'
  } else if (!input.nameValid) {
    nextStep = 'Add a name'
    hint = 'Add a name to continue'
  } else if (input.invalidFieldCount > 0) {
    nextStep = `Fix ${fieldCount(input.invalidFieldCount)}`
    hint = `Fix ${fieldCount(input.invalidFieldCount)} to continue`
  } else if (input.apk.uploadingName) {
    nextStep = 'Uploading the APK…'
    hint = 'Waiting for the APK upload'
  } else if (input.iconPending) {
    nextStep = 'Preparing the icon…'
    hint = 'Waiting for the icon'
  }

  return { ready: nextStep === 'Ready to create', nextStep, hint, items }
}
