import { sourceLocale, type Locale } from '@/i18n/locales'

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
