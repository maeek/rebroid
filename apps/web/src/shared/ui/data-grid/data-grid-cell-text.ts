/** Holds what a cell shows in a shorter form, or explains it; the grid's tooltip shows it. */
export const cellHintAttribute = 'data-grid-hint'

/** Text that a cell holds beside its value: labels for the narrow list, icons and copy buttons. */
const besideTheValue = '[data-grid-label], [data-grid-copy], [aria-hidden="true"], .sr-only, svg'

const control = 'a[href], button:not(:disabled)'

const isCutOff = (element: Element) => element.scrollWidth > element.clientWidth

const cellText = (element: Element) => {
  const parts: string[] = []
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const { parentElement, textContent } = walker.currentNode
    if (!parentElement?.closest(besideTheValue) && textContent?.trim()) parts.push(textContent)
  }
  return parts.join(' ').replaceAll(/\s+/g, ' ').trim()
}

export type HiddenCellText = { element: Element; text: string }

const hiddenTextOf = (element: Element): HiddenCellText | undefined => {
  const text = element.getAttribute(cellHintAttribute) ?? (isCutOff(element) ? cellText(element) : '')
  return text ? { element, text } : undefined
}

/**
 * What a cell does not show at the place a person points at or has focused: the hint of a short form, or the whole
 * value when it is cut off. A control within a longer value, such as "+2", has a tooltip of its own.
 */
export const hiddenCellText = (target: Element): HiddenCellText | undefined => {
  const cell = target.closest('td')
  if (!cell) return
  let hidden: HiddenCellText | undefined
  for (let element: Element | null = target; element && element !== cell; element = element.parentElement) {
    // A hint says more than the text it is on, so it wins over a cut-off part inside it.
    if (!hidden || element.hasAttribute(cellHintAttribute)) hidden = hiddenTextOf(element) ?? hidden
    if (element.matches('button')) break
  }
  if (hidden || !target.matches(control)) return hidden
  // A focused link has its text in elements of its own.
  for (const element of target.querySelectorAll('*')) {
    const inner = hiddenTextOf(element)
    if (inner) return inner
  }
}

/** The values of a row that have more to show, in the order they are read. */
const hiddenCellTexts = (row: HTMLTableRowElement) => {
  const found = new Set<Element>()
  for (const element of row.querySelectorAll('td:not([data-select-cell], [data-row-menu-cell]) *')) {
    const hidden = element.checkVisibility?.() === false ? undefined : hiddenCellText(element)
    if (hidden) found.add(hidden.element)
  }
  const elements = [...found]
  return elements.filter(element => !elements.some(inner => inner !== element && element.contains(inner)))
}

/**
 * Moves the focus between the values of a row that have more to show, which opens their tooltip, so none of them needs
 * a tab stop. Before the first one is the row itself. Answers whether there was a place to go to.
 */
export const focusHiddenCellText = (row: HTMLTableRowElement, step: 1 | -1) => {
  const elements = hiddenCellTexts(row)
  const focused = document.activeElement
  const current = elements.findIndex(
    element => focused !== row && (element.contains(focused) || focused?.contains(element))
  )
  const next = elements[current + step]
  if (!next) {
    if (step === 1 || current === -1) return false
    row.focus({ preventScroll: true })
    return true
  }
  const nextControl = next.closest(control) ?? next.querySelector(control)
  const target = nextControl ?? next
  if (!(target instanceof HTMLElement)) return false
  if (!nextControl) target.tabIndex = -1
  target.focus()
  return true
}
