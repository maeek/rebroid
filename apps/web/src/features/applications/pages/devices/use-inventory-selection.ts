import { useEffect, useRef, useState } from 'react'
import type { AppsListContextValue } from '@/features/applications/list/components/apps-list-context'

/** One selection across kinds. The device list keeps the chosen devices; the chosen virtual machines are kept here. */
export function useInventorySelection(devices: AppsListContextValue) {
  const [selecting, setSelecting] = useState(false)
  const [machineIds, setMachineIds] = useState<ReadonlySet<string>>(new Set())
  // The managed selection ends on its own after a bulk action; the machine selection ends with it.
  const wasManaging = useRef(false)
  useEffect(() => {
    if (wasManaging.current && !devices.isManaging) {
      setSelecting(false)
      setMachineIds(new Set())
    }
    wasManaging.current = devices.isManaging
  }, [devices.isManaging])
  return {
    active: devices.isManaging || selecting,
    deviceCount: devices.selectionCount,
    machineIds,
    setMachineIds,
    toggleMachine: (id: string) =>
      setMachineIds(current => {
        const next = new Set(current)
        if (!next.delete(id)) next.add(id)
        return next
      }),
    start: (machineId?: string) => {
      setMachineIds(new Set(machineId ? [machineId] : []))
      setSelecting(true)
      devices.startManaging()
    },
    end: () => {
      devices.exitManageMode()
      setSelecting(false)
      setMachineIds(new Set())
    }
  }
}
export type InventorySelection = ReturnType<typeof useInventorySelection>
