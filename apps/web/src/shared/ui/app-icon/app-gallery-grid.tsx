import type { ReactNode } from 'react'

/** Device frames are about 7.5rem wide; columns keep a little air around each frame and stretch to fill the row. */
export const AppGalleryGrid = ({ children, label }: { children: ReactNode; label: string }) => (
  <ul
    aria-label={label}
    className='grid grid-cols-2 items-start gap-x-2 gap-y-3 @min-[19rem]/gallery:grid-cols-3 @min-[26rem]/gallery:gap-x-3 @min-[26rem]/gallery:gap-y-4 @min-[36rem]/gallery:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]'
  >
    {children}
  </ul>
)
