import { useState } from 'react'
import type { InventorySelection } from '@/shared/model/machines/machine-inventory'

/** The selection of the Machines page. Each kind looks up its own machines in it, so one that is gone counts nowhere. */
export function useInventorySelection(): InventorySelection {
  const [active, setActive] = useState(false)
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())
  return {
    active,
    ids,
    toggle: id =>
      setIds(current => {
        const next = new Set(current)
        if (!next.delete(id)) next.add(id)
        return next
      }),
    start: (chosen = []) => {
      setIds(new Set(chosen))
      setActive(true)
    },
    end: () => {
      setIds(new Set())
      setActive(false)
    }
  }
}
