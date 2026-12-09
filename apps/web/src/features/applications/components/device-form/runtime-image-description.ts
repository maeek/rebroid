/** One line about what an image boots, such as "Android 14 with Google Play services." */
export const runtimeImageDescription = (androidVersion: string | null, includesGooglePlay: boolean | null) => {
  const android = androidVersion ? `Android ${androidVersion}` : 'Android'
  if (includesGooglePlay === true) return `${android} with Google Play services.`
  if (includesGooglePlay === false) return `${android} without Google Play services.`
  return androidVersion ? `${android}.` : 'Container image used to boot Android.'
}
