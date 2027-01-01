'use client'

import { createContext, type ReactNode } from 'react'

export const FormLoadingContext = createContext(false)

/** A form that cannot be used yet. Its fields show placeholders, because their values are still being read. */
export const FormLoadingBoundary = ({
  children,
  blank = false
}: {
  children: ReactNode
  /** It adds something new, so it starts from values that are known already and its fields show at once. */
  blank?: boolean
}) => (
  <FormLoadingContext.Provider value={!blank}>
    <div
      aria-busy='true'
      inert
      className='w-full min-w-0'
    >
      {children}
    </div>
  </FormLoadingContext.Provider>
)
