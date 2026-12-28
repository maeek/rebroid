'use client'

import { storeChoice, useStoredChoice } from '@/hooks/use-stored-choice'

export type DataGridDensity = 'comfortable' | 'compact'

const storageKey = 'rebroid.grid-density'

/** One row density for every grid, remembered in this browser. */
export const useGridDensity = () =>
  useStoredChoice<DataGridDensity>(storageKey, ['comfortable', 'compact'], 'comfortable')[0]

export const setGridDensity = (density: DataGridDensity) => storeChoice(storageKey, density)
