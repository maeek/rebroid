'use client'

import { useState } from 'react'

export const useDialogPayload = <T>(value: T | null) => {
  const [retained, setRetained] = useState(value)

  // Keeps the last payload so a closing dialog does not empty while it animates out.
  if (value !== null && value !== retained) setRetained(value)

  return {
    payload: value ?? retained,
    onOpenChangeComplete: (open: boolean) => {
      if (!open) setRetained(null)
    }
  }
}
