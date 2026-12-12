'use client'

import dynamic from 'next/dynamic'
import { Skeleton } from '@/components/ui/skeleton'
import type { Topology } from './network-topology-model'

const NetworkTopologyDiagram = dynamic(
  () => import('./network-topology-diagram').then(module => module.NetworkTopologyDiagram),
  { ssr: false, loading: () => <Skeleton className='size-full' /> }
)

const diagramHeight = (topology: Topology) => Math.min(Math.max(topology.height + 96, 200), 480)

/** A read-only drawing of a resource's network connections. The diagram library loads only when one is shown. */
export const NetworkTopology = ({ topology, label }: { topology: Topology; label: string }) => (
  <figure
    aria-label={label}
    className='relative m-0 overflow-hidden rounded-control border border-surface-border/60'
    style={{ height: diagramHeight(topology) }}
  >
    <NetworkTopologyDiagram topology={topology} />
  </figure>
)
