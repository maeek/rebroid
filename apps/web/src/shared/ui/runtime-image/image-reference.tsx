'use client'

import { shortImageReference } from '@/shared/model/runtime-image/image-display-name'
import { useCellHint } from '@/shared/ui/data-grid/data-grid-cell-hint'

/** An image reference in its short form, with the full one in a tooltip. */
export const ImageReference = ({ reference }: { reference: string }) => {
  const hint = useCellHint()
  const short = shortImageReference(reference)
  return short === reference ? reference : <span {...hint(reference)}>{short}</span>
}
