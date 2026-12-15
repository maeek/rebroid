import { useTranslations } from 'next-intl'

type RuntimeImageTranslator = ReturnType<typeof useTranslations<'applications.components.deviceForm.runtimeImage'>>

const describe = (t: RuntimeImageTranslator, androidVersion: string | null, includesGooglePlay: boolean | null) => {
  const version = androidVersion ?? 'none'
  if (includesGooglePlay === true) return t('withGooglePlay', { version })
  if (includesGooglePlay === false) return t('withoutGooglePlay', { version })
  return androidVersion ? t('android', { version }) : t('unknown')
}

/** One line about what an image boots, such as "Android 14 with Google Play services.", in the active language. */
export const useRuntimeImageDescription = () => {
  const t = useTranslations('applications.components.deviceForm.runtimeImage')
  return (androidVersion: string | null, includesGooglePlay: boolean | null) =>
    describe(t, androidVersion, includesGooglePlay)
}
