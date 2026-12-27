/**
 * On a touch screen noVNC draws the pointer over the whole page, and takes it away when the mouse leaves its canvas. A
 * finger never does, so the pointer would stay over the page that a person opens next. This says that it left: on a
 * touch anywhere else, and once the screen no longer shows.
 */
export const hideTouchCursorOutside = (element: HTMLElement) => {
  const leave = () => element.querySelector('canvas')?.dispatchEvent(new MouseEvent('mouseleave'))
  const onPointerDown = ({ target }: PointerEvent) => {
    if (!(target instanceof Node) || !element.contains(target)) leave()
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  const observer =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(entries => {
          if (!entries.at(-1)?.isIntersecting) leave()
        })
  observer?.observe(element)
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    observer?.disconnect()
  }
}
