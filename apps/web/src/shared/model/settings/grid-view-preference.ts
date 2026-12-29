/** The lists that can also be shown as cards. */
export const cardLists = [
  'containers',
  'hosts',
  'images',
  'networks',
  'vm-networks',
  'vm-pools',
  'vm-templates',
  'volumes'
] as const

export type CardList = (typeof cardLists)[number]

/** Set while a list is shown as cards. A cookie, so that the first paint already has the right view. */
export const gridCardsCookie = (list: CardList) => `rebroid-cards-${list}`

export const isShownAsCards = (value: string | undefined) => value === 'true'
