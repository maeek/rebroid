import { sourceLocale, type Locale } from '@/i18n/locales'

/**
 * A count with its English noun, such as "1 container" or "3 containers". The plural defaults to the singular plus
 * "s". `locale` groups the count's digits, such as "12,040 errors".
 *
 * @deprecated English only. Use an ICU plural message instead:
 * `"{count, plural, one {# container} other {# containers}}"`.
 */
export const countLabel = (
  count: number,
  singular: string,
  plural = `${singular}s`,
  { locale }: { locale?: Locale } = {}
) => `${locale ? new Intl.NumberFormat(locale).format(count) : count} ${count === 1 ? singular : plural}`

const pluralRules = new Map<Locale, Intl.PluralRules>()

/**
 * The CLDR plural form of `count` in `locale`: English has `one` and `other`; Polish adds `few` (2–4, 22–24, …) and
 * `many` (0, 5–21, …), with `other` for fractions. Messages pick their form with ICU plurals; use this only where a
 * form must be chosen in code.
 */
export const pluralCategory = (count: number, locale: Locale = sourceLocale) => {
  let rules = pluralRules.get(locale)
  if (!rules) {
    rules = new Intl.PluralRules(locale)
    pluralRules.set(locale, rules)
  }
  return rules.select(count)
}
