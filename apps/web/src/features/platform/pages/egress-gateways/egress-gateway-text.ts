import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import type { EgressGatewayTranslator } from './egress-gateway-translator'
import type { Locale } from '@/i18n/locales'
import type { EgressGatewayState } from '@/shared/contracts/egress-gateways'

/** A gateway state's name and explanation in the page language. Tone and routing come from the shared presentation. */
export const egressStatePresentation = (t: EgressGatewayTranslator, state: EgressGatewayState) => ({
  ...egressGatewayStatePresentation(state),
  label: t(`state.${state}.label`),
  description: t(`state.${state}.description`)
})

/** The exit country's name in the locale, or the reported value when it is not a region code. */
export const exitCountryNameIn = (country: string | null, locale: Locale) => {
  const value = country?.trim()
  if (!value) return null
  if (!/^[A-Za-z]{2}$/.test(value)) return value
  return new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' }).of(value.toUpperCase()) ?? value
}

/** The last exit IP with its country, for example "185.65.134.7 · Sweden". */
export const exitLocationText = (exitIp: string | null, country: string | null, locale: Locale) => {
  if (!exitIp) return null
  const name = exitCountryNameIn(country, locale)
  return name ? `${exitIp} · ${name}` : exitIp
}
