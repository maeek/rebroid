'use client'

import { useMediaQuery } from './use-media-query'

/** Matches the `touch` CSS variant: a wide screen with a mouse or trackpad, such as Samsung DeX, is not touch-first. */
export const coarsePointerQuery = '(pointer: coarse) and (not ((any-pointer: fine) and (width >= 64rem)))'

/** True when the primary pointer is a finger; touch-first gestures such as long-press selection key off it. */
export const useCoarsePointer = () => useMediaQuery(coarsePointerQuery, false)
