'use client'

import { useEffect, useId, useState, type RefObject } from 'react'
import { Tooltip, TooltipContent } from '@/components/ui/tooltip'
import { coarsePointerQuery } from '@/hooks/use-coarse-pointer'
import { cellHintAttribute, hiddenCellText, type HiddenCellText } from './data-grid-cell-text'
import { isNestedInteractiveTarget } from './data-grid-row-interactions'

const openDelay = 350
/** Long enough to move the pointer from a value onto its tooltip, to select text there. */
const closeDelay = 120

/** Whether a tap on this place of a row has nothing else to do, so it can show what is cut off there. */
const isFreeTap = (target: Element) => {
  if (!window.matchMedia(coarsePointerQuery).matches || target.closest('[data-selecting]')) return false
  const row = target.closest<HTMLTableRowElement>('tr[data-row-link]')
  return Boolean(row && !row.querySelector('[data-grid-title] a[href]') && !isNestedInteractiveTarget(target, row))
}

/**
 * One tooltip for every cell of a grid. It shows a value in full where the cell cuts it off, or the hint of a short
 * form. It opens under a mouse, on the focus of a keyboard, and with a tap in a row that opens nothing.
 */
export function DataGridCellTooltip({ containerRef }: { containerRef: RefObject<HTMLElement | null> }) {
  const id = useId()
  const [shown, setShown] = useState<HiddenCellText>()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let timer: number | undefined
    let current: Element | undefined
    let described: Element | undefined

    const hide = () => {
      window.clearTimeout(timer)
      described?.removeAttribute('aria-describedby')
      described = undefined
      current = undefined
      setOpen(false)
    }
    const show = (hidden: HiddenCellText) => {
      window.clearTimeout(timer)
      current = hidden.element
      setShown(hidden)
      setOpen(true)
    }
    const overPopup = (target: EventTarget | null) => target instanceof Element && target.closest(`[id="${id}"]`)

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !(event.target instanceof Element)) return
      const hidden = hiddenCellText(event.target)
      window.clearTimeout(timer)
      if (hidden?.element === current) return
      if (hidden) timer = window.setTimeout(() => show(hidden), current ? 0 : openDelay)
      else if (current) timer = window.setTimeout(hide, closeDelay)
    }
    const onPointerLeave = () => {
      window.clearTimeout(timer)
      if (current) timer = window.setTimeout(hide, closeDelay)
    }
    const onPopupPointerOver = (event: PointerEvent) => {
      if (overPopup(event.target)) window.clearTimeout(timer)
      else if (current && !container.contains(event.target as Node)) onPointerLeave()
    }
    const onFocusIn = ({ target }: FocusEvent) => {
      if (!(target instanceof Element) || !target.matches(':focus-visible')) return
      const hidden = hiddenCellText(target)
      if (!hidden) return
      hide()
      show(hidden)
      // What is only cut off is read out in full anyway.
      if (hidden.element.hasAttribute(cellHintAttribute) && !target.hasAttribute('aria-describedby')) {
        target.setAttribute('aria-describedby', id)
        described = target
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!overPopup(event.target)) hide()
    }
    const onClick = ({ target }: MouseEvent) => {
      const hidden = target instanceof Element && isFreeTap(target) ? hiddenCellText(target) : undefined
      if (hidden) show(hidden)
    }
    const onKeyDown = ({ key }: KeyboardEvent) => {
      if (key === 'Escape') hide()
    }

    const listening = new AbortController()
    const { signal } = listening
    container.addEventListener('pointerover', onPointerOver, { signal })
    container.addEventListener('pointerleave', onPointerLeave, { signal })
    container.addEventListener('focusin', onFocusIn, { signal })
    container.addEventListener('focusout', hide, { signal })
    container.addEventListener('click', onClick, { signal })
    container.addEventListener('scroll', hide, { signal, passive: true })
    document.addEventListener('pointerover', onPopupPointerOver, { signal })
    document.addEventListener('pointerdown', onPointerDown, { signal, capture: true })
    document.addEventListener('keydown', onKeyDown, { signal, capture: true })
    return () => {
      window.clearTimeout(timer)
      described?.removeAttribute('aria-describedby')
      listening.abort()
    }
  }, [containerRef, id])

  if (!shown) return null
  return (
    <Tooltip
      open={open}
      onOpenChangeComplete={isOpen => {
        if (!isOpen) setShown(undefined)
      }}
    >
      <TooltipContent
        id={id}
        role='tooltip'
        anchor={shown.element}
        align='start'
        className='max-h-[min(50dvh,var(--available-height))] max-w-[min(32rem,var(--available-width))] overflow-auto whitespace-pre-line select-text [overflow-wrap:anywhere]'
      >
        {shown.text}
      </TooltipContent>
    </Tooltip>
  )
}
