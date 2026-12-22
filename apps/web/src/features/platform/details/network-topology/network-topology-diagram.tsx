'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  IconBox,
  IconDeviceDesktop,
  IconFocusCentered,
  IconNetwork,
  IconRouter,
  IconWorld,
  IconWorldOff,
  IconZoomIn,
  IconZoomOut,
  type Icon
} from '@tabler/icons-react'
import {
  Background,
  BackgroundVariant,
  Handle,
  Panel,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { StatusDot } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'
import {
  fitTopology,
  topologyZoom,
  type Topology,
  type TopologyNodeData,
  type TopologyPolicy
} from './network-topology-model'
import styles from './network-topology.module.css'
import type { Route } from 'next'
import '@xyflow/react/dist/base.css'

type TopologyFlowNode = Node<TopologyNodeData, 'topology'>

const linkClassName =
  'nopan nodrag truncate rounded-control text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const Title = ({ href, children, mono = false }: { href: Route | null; children: string; mono?: boolean }) =>
  href ? (
    <Link
      href={href}
      title={children}
      className={cn(linkClassName, 'block font-medium', mono && 'font-mono text-xs')}
    >
      {children}
    </Link>
  ) : (
    <span
      title={children}
      className={cn('block truncate font-medium text-foreground', mono && 'font-mono text-xs')}
    >
      {children}
    </span>
  )

const Detail = ({ children, mono = false }: { children: ReactNode; mono?: boolean }) => (
  <span className={cn('block truncate text-xs text-foreground-muted', mono && 'font-mono')}>{children}</span>
)

const Card = ({
  icon: CardIcon,
  tone = 'plain',
  children
}: {
  icon: Icon
  tone?: 'plain' | 'focused' | 'blocked'
  children: ReactNode
}) => (
  <div
    className={cn(
      'flex size-full items-center gap-2.5 rounded-control border px-3 text-sm',
      tone === 'plain' && 'border-surface-border/60 bg-surface-elevated',
      tone === 'focused' && 'border-primary/60 bg-primary/14',
      tone === 'blocked' && 'border-dashed border-surface-border text-foreground-muted'
    )}
  >
    <CardIcon
      aria-hidden
      className={cn('size-4.5 shrink-0', tone === 'focused' ? 'text-primary' : 'text-foreground-muted')}
    />
    <div className='grid min-w-0 flex-1 gap-0.5'>{children}</div>
  </div>
)

const PolicyLines = ({ policy }: { policy: TopologyPolicy }) => {
  const t = useTranslations('platformDetails.topology')

  return (
    <>
      <Link
        href={policy.href}
        title={t('deviceNetworkSettings')}
        className={cn(linkClassName, 'block text-xs')}
      >
        {policy.access}
      </Link>
      <span
        title={policy.description}
        className='flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted'
      >
        <StatusDot
          tone={policy.tone}
          size='sm'
        />
        <span className='truncate'>{policy.enforcement}</span>
      </span>
    </>
  )
}

const NodeBody = ({ data }: { data: TopologyNodeData }) => {
  const t = useTranslations('platformDetails.topology')

  switch (data.kind) {
    case 'container':
      return (
        <Card
          icon={IconBox}
          tone={data.focused ? 'focused' : 'plain'}
        >
          <span className='flex min-w-0 items-center gap-1.5'>
            <span
              aria-hidden
              className={cn('size-1.5 shrink-0 rounded-full', data.running ? 'bg-success' : 'bg-foreground-subtle')}
            />
            <span className='sr-only'>{data.running ? t('running') : t('notRunning')}</span>
            <Title href={data.href}>{data.title}</Title>
          </span>
          {data.detail ? <Detail mono>{data.detail}</Detail> : null}
        </Card>
      )
    case 'network':
      return (
        <Card
          icon={IconNetwork}
          tone={data.focused ? 'focused' : 'plain'}
        >
          <Title href={data.href}>{data.title}</Title>
          <Detail>{data.detail}</Detail>
        </Card>
      )
    case 'gateway':
      return (
        <Card icon={IconRouter}>
          <span className='font-medium'>{t('gateway')}</span>
          <Detail mono>{data.address}</Detail>
        </Card>
      )
    case 'outbound':
      return (
        <Card
          icon={data.blocked ? IconWorldOff : IconWorld}
          tone={data.blocked ? 'blocked' : 'plain'}
        >
          <span className='font-medium'>{data.title}</span>
          <Detail>{data.detail}</Detail>
          {data.policy ? <PolicyLines policy={data.policy} /> : null}
        </Card>
      )
    case 'host':
      return (
        <Card icon={IconDeviceDesktop}>
          <span className='font-medium'>{t('publishedOnHost')}</span>
          {data.bindings.map(binding => (
            <Detail
              key={binding}
              mono
            >
              {binding}
            </Detail>
          ))}
        </Card>
      )
    case 'members':
      return (
        <div className='flex size-full flex-col justify-center gap-1 rounded-control border border-dashed border-surface-border px-3 text-sm'>
          <span className='text-xs text-foreground-muted'>{data.title}</span>
          {data.members.map(member => (
            <span
              key={member.key}
              className='flex h-5 min-w-0 items-baseline justify-between gap-3'
            >
              <Link
                href={member.href}
                title={member.name}
                className={linkClassName}
              >
                {member.name}
              </Link>
              {member.address ? (
                <span className='shrink-0 font-mono text-xs text-foreground-muted'>{member.address}</span>
              ) : null}
            </span>
          ))}
          {data.hiddenCount && data.href ? (
            <Link
              href={data.href}
              className={cn(linkClassName, 'h-5 text-xs')}
            >
              {t('members.moreOnNetwork', { count: data.hiddenCount })}
            </Link>
          ) : null}
        </div>
      )
  }
}

const TopologyNodeView = ({ data }: NodeProps<TopologyFlowNode>) => (
  <>
    <Handle
      id='left'
      type='target'
      position={Position.Left}
      isConnectable={false}
      className={styles.handle}
    />
    <Handle
      id='top'
      type='target'
      position={Position.Top}
      isConnectable={false}
      className={styles.handle}
    />
    <NodeBody data={data} />
    <Handle
      id='right'
      type='source'
      position={Position.Right}
      isConnectable={false}
      className={styles.handle}
    />
    <Handle
      id='bottom'
      type='source'
      position={Position.Bottom}
      isConnectable={false}
      className={styles.handle}
    />
  </>
)

const nodeTypes = { topology: TopologyNodeView }

const ZoomControls = ({ onFit }: { onFit: () => void }) => {
  const t = useTranslations('platformDetails.topology.zoom')
  const { zoomIn, zoomOut } = useReactFlow()
  const controls: [label: string, icon: Icon, run: () => void][] = [
    [t('in'), IconZoomIn, () => void zoomIn({ duration: 150 })],
    [t('out'), IconZoomOut, () => void zoomOut({ duration: 150 })],
    [t('fit'), IconFocusCentered, onFit]
  ]
  return (
    <Panel
      position='top-right'
      className='flex gap-1'
    >
      {controls.map(([label, ControlIcon, run]) => (
        <Button
          key={label}
          type='button'
          variant='outline'
          size='icon-sm'
          aria-label={label}
          title={label}
          onClick={run}
        >
          <ControlIcon className='size-4' />
        </Button>
      ))}
    </Panel>
  )
}

export const NetworkTopologyDiagram = ({ topology }: { topology: Topology }) => {
  const wrapper = useRef<HTMLDivElement>(null)
  const flow = useRef<ReactFlowInstance<TopologyFlowNode> | null>(null)
  // Hidden until the first fit, so the drawing never shows at its unfitted position.
  const [fitted, setFitted] = useState(false)

  const fit = useCallback(
    (duration = 0) => {
      const element = wrapper.current
      if (!element || !flow.current) return
      void flow.current.setViewport(fitTopology(topology, element.clientWidth, element.clientHeight), { duration })
    },
    [topology]
  )
  const initialise = useCallback(
    (instance: ReactFlowInstance<TopologyFlowNode>) => {
      flow.current = instance
      fit()
      setFitted(true)
    },
    [fit]
  )
  // Fit again when the drawing changes, and when the panel changes width, as when the sidebar collapses.
  useEffect(() => {
    const element = wrapper.current
    if (!element) return
    fit()
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      fit()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [fit])
  const markerId = `topology-arrow-${useId().replace(/[^a-zA-Z0-9]/g, '')}`

  const nodes = useMemo<TopologyFlowNode[]>(
    () =>
      topology.nodes.map(node => ({
        id: node.id,
        type: 'topology',
        position: { x: node.x, y: node.y },
        width: node.width,
        height: node.height,
        data: node.data
      })),
    [topology]
  )
  const edges = useMemo<Edge[]>(
    () =>
      topology.edges.map(edge => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceHandle: edge.sourceSide,
        targetHandle: edge.targetSide,
        type: 'smoothstep',
        pathOptions: { borderRadius: 12 },
        className: cn(styles.edge, edge.tone === 'focus' && styles.focus, edge.dashed && styles.dashed),
        markerEnd: edge.arrow ? markerId : undefined,
        label: edge.label ?? undefined,
        labelShowBg: Boolean(edge.label),
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6
      })),
    [markerId, topology]
  )

  return (
    <div
      ref={wrapper}
      className={cn(styles.diagram, 'size-full', !fitted && 'invisible')}
    >
      <svg
        aria-hidden
        className={styles.markers}
      >
        <defs>
          <marker
            id={markerId}
            viewBox='0 0 10 10'
            refX='9'
            refY='5'
            markerWidth='7'
            markerHeight='7'
            orient='auto-start-reverse'
          >
            <path
              d='M 0 0 L 10 5 L 0 10 z'
              className={styles.arrow}
            />
          </marker>
        </defs>
      </svg>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={initialise}
        proOptions={{ hideAttribution: true }}
        minZoom={topologyZoom.min * 0.6}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={16}
          size={1}
          color='var(--color-surface-border)'
        />
        <ZoomControls onFit={() => fit(150)} />
      </ReactFlow>
    </div>
  )
}
