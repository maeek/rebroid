import type { MouseEvent } from 'react'

/** The row whose context menu is open, after one row's menu opens or closes. */
export const nextOpenMenuId = (current: string | undefined, rowId: string, open: boolean) => {
  if (open) return rowId
  return current === rowId ? undefined : current
}

const interactiveRowTargetSelector = [
  'a',
  'button',
  'input',
  'label',
  'select',
  'textarea',
  'summary',
  '[contenteditable="true"]',
  '[data-row-activation-ignore]',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="switch"]'
].join(',')

/**
 * Rows without an activation handler open their title link when the empty part of the row is clicked,
 * so the whole row is a target. Selecting text or modifier clicks are left alone.
 */
export const openTitleLink = (event: MouseEvent<HTMLTableRowElement>) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (window.getSelection()?.toString()) return
  const links = event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-grid-title] a[href]')
  if (links.length === 1) links[0].click()
}

export const isNestedInteractiveTarget = (target: EventTarget | null, row: HTMLTableRowElement) => {
  if (!(target instanceof Element) || target === row) return false
  const interactiveTarget = target.closest(interactiveRowTargetSelector)
  return interactiveTarget !== null && interactiveTarget !== row
}
