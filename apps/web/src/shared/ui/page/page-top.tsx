/**
 * Marks the top of the document for a page whose layout draws everything above it. After a navigation Next.js scrolls
 * to the first element of the page alone. Without the mark, that is a section far below a machine's screen, or
 * nothing at all when the layout draws the section too.
 */
export const PageTop = () => (
  <span
    aria-hidden
    data-slot='page-top'
    className='pointer-events-none absolute top-0 left-0 size-px'
  />
)
