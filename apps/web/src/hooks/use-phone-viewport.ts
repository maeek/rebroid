'use client'

import { useMediaQuery } from './use-media-query'

const phoneViewport = '(max-width: 639.98px)'

/** True below the `sm` breakpoint, where long lists load more as they scroll instead of paging. */
export const usePhoneViewport = () => useMediaQuery(phoneViewport, false)
