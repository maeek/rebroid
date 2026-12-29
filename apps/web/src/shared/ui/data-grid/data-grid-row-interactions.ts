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

/** A click that asks for nothing more, such as a new tab. */
export const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

/**
 * Rows without an activation handler open their title link when the empty part of the row is clicked,
 * so the whole row is a target. Selecting text or modifier clicks are left alone.
 */
export const openTitleLink = (event: MouseEvent<HTMLTableRowElement>) => {
  if (!isPlainClick(event) || window.getSelection()?.toString()) return
  const links = event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-grid-title] a[href]')
  if (links.length === 1) links[0].click()
}

/** Whether an event belongs to a control of the row, or to a dialog or list that one of them opened. */
export const isNestedInteractiveTarget = (target: EventTarget | null, row: HTMLTableRowElement) => {
  if (!(target instanceof Element) || target === row) return false
  // React passes on the events of what a row opens, although it is elsewhere in the document.
  if (!row.contains(target)) return true
  const interactiveTarget = target.closest(interactiveRowTargetSelector)
  // The search goes on above the row, up to a list that scrolls and takes focus itself.
  return interactiveTarget !== null && interactiveTarget !== row && row.contains(interactiveTarget)
}
