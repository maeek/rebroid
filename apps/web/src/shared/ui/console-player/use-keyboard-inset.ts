import { useEffect, useState, type RefObject } from 'react'

/** Less than this is a browser's own bars, which come and go. */
const leastKeyboard = 120

/** How much of the window the on-screen keyboard covers while something in the element has the focus. */
export const useKeyboardInset = (element: RefObject<HTMLElement | null>) => {
  const [inset, setInset] = useState(0)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => {
      const typing = element.current?.contains(document.activeElement) ?? false
      // A page that is zoomed in shows less of itself too.
      const covered = viewport.scale > 1.01 ? 0 : window.innerHeight - viewport.height - viewport.offsetTop
      setInset(typing && covered >= leastKeyboard ? Math.round(covered) : 0)
    }
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [element])

  return inset
}
