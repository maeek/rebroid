import { createContext, useContext } from 'react'
import type { WorkflowResourceInput } from '@rebroid/core/automation/definition'
import type { ManagedKind } from '@rebroid/core/automation/management/action'

type AskAtRun = {
  /** The objects that are picked when the workflow starts. */
  inputs: readonly WorkflowResourceInput[]
  /** Adds an input for an object and uses it, in one step of undo. */
  ask: (kind: ManagedKind, name: string, use: (key: string) => void) => void
}

export const AskAtRunContext = createContext<AskAtRun>({ inputs: [], ask: () => undefined })

/** The inputs of the workflow that name an object of a kind, and how to add one. */
export const useAskAtRun = (kind: ManagedKind) => {
  const { inputs, ask } = useContext(AskAtRunContext)
  return {
    inputs: inputs.filter(input => input.kind === kind),
    ask: (name: string, use: (key: string) => void) => ask(kind, name, use)
  }
}
