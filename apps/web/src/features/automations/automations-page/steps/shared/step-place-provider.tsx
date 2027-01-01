import { useContext, type ReactNode } from 'react'
import { StepSurroundingsContext, WorkflowMachineTypeContext } from './workflow-machine-type'
import type { ListPlace } from '../tree/list-places'

/** Tells the pickers and fields inside what fits at a place: on a machine of this type, and which blocks. */
export const StepPlaceProvider = ({ place, children }: { place: ListPlace | undefined; children: ReactNode }) => {
  const workflowType = useContext(WorkflowMachineTypeContext)
  if (!place) return children
  return (
    <WorkflowMachineTypeContext value={place.blockType ?? workflowType}>
      <StepSurroundingsContext value={place}>{children}</StepSurroundingsContext>
    </WorkflowMachineTypeContext>
  )
}
