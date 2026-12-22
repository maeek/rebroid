'use client'

import { usePathname } from 'next/navigation'

/**
 * The section of a detail page the address names, for a frame that stays mounted while its sections change: the last
 * path segment, or the overview, whose address has no section.
 */
export const useRouteSection = <Section extends string>(sections: readonly Section[]): Section | 'overview' => {
  const last = usePathname().split('/').at(-1)
  return sections.find(section => section === last) ?? 'overview'
}
