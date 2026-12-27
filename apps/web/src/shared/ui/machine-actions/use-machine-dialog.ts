'use client'

import { useState } from 'react'

/**
 * The dialog a machine action opened. One serves a list of machines: it keeps the machine it is about until another
 * one opens, so the dialog can close with its words in place. Each opening is a new dialog, by `key`.
 */
export const useMachineDialog = <Id extends string, Machine>() => {
  const [shown, setShown] = useState<{ id: Id; machine: Machine; key: number } | null>(null)
  const [open, setOpen] = useState(false)
  return {
    shown,
    open,
    setOpen,
    show: (id: Id, machine: Machine) => {
      setShown(current => ({ id, machine, key: (current?.key ?? 0) + 1 }))
      setOpen(true)
    }
  }
}
