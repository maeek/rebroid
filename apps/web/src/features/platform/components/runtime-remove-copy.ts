import { useTranslations } from 'next-intl'
import type { PlatformTranslator } from './platform-translator'

export type RemovableResource = 'image' | 'network' | 'volume'

/**
 * The title and confirm label of a dialog that removes Docker resources, shared by the lists and detail pages:
 * "Remove “redroid”?" for one, "Remove 3 images?" for several.
 */
export const removeResourceCopy = (t: PlatformTranslator, noun: RemovableResource, labels: readonly string[]) =>
  labels.length === 1
    ? { title: t(`remove.${noun}.titleOne`, { name: labels[0] }), confirmLabel: t(`remove.${noun}.confirmOne`) }
    : { title: t(`remove.${noun}.titleMany`, { count: labels.length }), confirmLabel: t(`remove.${noun}.confirmMany`) }

/** `removeResourceCopy` in the active language. */
export const useRemoveResourceCopy = () => {
  const t = useTranslations('platform')
  return (noun: RemovableResource, labels: readonly string[]) => removeResourceCopy(t, noun, labels)
}
