/** The value as an IANA time zone the runtime accepts, or undefined. */
export const validTimeZone = (value: string | undefined): string | undefined => {
  if (!value) return undefined
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

export const serverTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
