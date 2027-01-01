'use client'

import { useMemo } from 'react'
import { isSameRef } from '@rebroid/core/automation/management/ref'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import type { BindingValue, WorkflowResources, WorkflowResourcesQuery } from '@/shared/contracts/workflow-resources'
import type { ManagedKind, ManagedRef } from '@rebroid/core/automation/management/action'

/** Long enough for a form with several fields of a kind, and short enough to show what was made meanwhile. */
const staleTime = 20_000

/** The objects of a kind that the person can see. */
export const useWorkflowResources = ({ kind, uses, machine }: WorkflowResourcesQuery, enabled = true) => {
  const query = useQuery({
    enabled,
    queryKey: ['workflow-resources', kind, uses ?? '', machine?.hostId ?? '', machine?.uuid ?? ''],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ ...(uses && { uses }), ...machine })
      return getBff<WorkflowResources>(`/api/bff/automations/resources/${kind}?${params}`, signal)
    },
    staleTime,
    refetchOnWindowFocus: false,
    retry: false
  })
  return {
    found: query.data,
    failed: query.isError && !query.isFetching,
    retry: () => void query.refetch()
  }
}

/** The workflows that a step can run, with what they need, by their ID. Undefined until they are known. */
export const useRunnableWorkflows = (enabled: boolean) => {
  const { found } = useWorkflowResources({ kind: 'workflow', uses: workflowRunUses }, enabled)
  return useMemo(
    () =>
      found &&
      new Map(
        found.items.flatMap(({ ref, name, runs }) => ('id' in ref && ref.id && runs ? [[ref.id, { name, runs }]] : []))
      ),
    [found]
  )
}

export const isBinding = (value: ManagedRef | BindingValue): value is BindingValue =>
  '$input' in value || '$ref' in value

const isComplete = ({ unavailable, incomplete }: WorkflowResources) => !unavailable && !incomplete

/** What a list says about an object: its entry, or that the object is gone. Undefined while it says neither. */
export const lookUp = (kind: ManagedKind, ref: ManagedRef, found: WorkflowResources | undefined) => {
  if (!found) return undefined
  const entry = found.items.find(item => isSameRef(kind, item.ref, ref))
  if (entry) return entry
  return isComplete(found) ? 'gone' : undefined
}

/** What to call an object that is not in the list. */
export const refName = (ref: ManagedRef) => {
  if (ref.label) return ref.label
  if ('name' in ref) return ref.name
  return 'uuid' in ref ? ref.uuid : ref.id
}
