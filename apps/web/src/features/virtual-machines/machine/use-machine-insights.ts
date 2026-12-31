'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type {
  VirtualMachineCompatibility,
  VirtualMachineGuestInfo,
  VirtualMachineHealth,
  VirtualMachinePendingChanges
} from '@/shared/contracts/virtual-machines'

type MachineInsight = 'pending' | 'compatibility' | 'health' | 'guest'

/** Every insight of one machine shares this prefix, so an applied change can refresh them together. */
export const machineInsightsQueryKey = (hostId: string, uuid: string) =>
  ['virtual-machines', 'insights', hostId, uuid] as const

const insightKey = (hostId: string, uuid: string, insight: MachineInsight, ...rest: unknown[]) =>
  [...machineInsightsQueryKey(hostId, uuid), insight, ...rest] as const

const paths: Record<MachineInsight, string> = {
  pending: 'definition/pending',
  compatibility: 'definition/compatibility',
  health: 'health',
  guest: 'guest'
}

const read =
  <T>(hostId: string, uuid: string, insight: MachineInsight) =>
  ({ signal }: { signal: AbortSignal }) =>
    getBff<T>(`${virtualMachineRoute(hostId, uuid)}/${paths[insight]}`, signal)

/** What a running machine gets at its next start. Refreshed when the window regains focus. */
export const usePendingChanges = (hostId: string, uuid: string, enabled = true) =>
  useQuery({
    queryKey: insightKey(hostId, uuid, 'pending'),
    queryFn: read<VirtualMachinePendingChanges>(hostId, uuid, 'pending'),
    enabled,
    retry: false
  })

/**
 * What the host supports for the machine. It follows the stored definition's revision, because the machine type and
 * emulator it is checked for can change with an edit; within one revision the host's answer rarely changes.
 */
export const useMachineCompatibility = (hostId: string, uuid: string, revision: string | undefined, enabled = true) =>
  useQuery({
    queryKey: insightKey(hostId, uuid, 'compatibility', revision),
    queryFn: read<VirtualMachineCompatibility>(hostId, uuid, 'compatibility'),
    enabled,
    staleTime: 5 * 60_000,
    retry: false
  })

export const useMachineHealth = (hostId: string, uuid: string, enabled = true) =>
  useQuery({
    queryKey: insightKey(hostId, uuid, 'health'),
    queryFn: read<VirtualMachineHealth>(hostId, uuid, 'health'),
    enabled,
    refetchInterval: 30_000,
    retry: false
  })

/** The guest agent is asked only when the user asks: the read waits for the guest. */
export const useMachineGuestInfo = (hostId: string, uuid: string, enabled: boolean) =>
  useQuery({
    queryKey: insightKey(hostId, uuid, 'guest'),
    queryFn: read<VirtualMachineGuestInfo>(hostId, uuid, 'guest'),
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false
  })
