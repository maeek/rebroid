import type { ReactNode } from 'react'
import { IconClock, IconClockOff, IconPlayerPlay, IconTrash } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { workflowTypeIcons } from '../automations-page/editor/workflow-type-icons'
import { AutomationCommandIcon, blockIcons } from '../automations-page/steps/catalog/automation-command-catalog'
import { deletes, starterFlow, type FlowNode } from './starter-flow'
import type { StarterId } from './workflow-starters'

const iconClassName = 'size-4'
const nodeClassName = 'grid size-7 shrink-0 place-items-center'

const Line = () => <span className='h-px w-3 shrink-0 bg-control-edge/60' />

const Step = ({ uses }: { uses: string }) => (
  <span className={cn(nodeClassName, 'rounded-[0.625rem] bg-foreground/8')}>
    {deletes(uses) ? (
      <IconTrash className={iconClassName} />
    ) : (
      <AutomationCommandIcon
        uses={uses}
        className={iconClassName}
      />
    )}
  </span>
)

/** A block holds the steps that it repeats, as on the canvas. One inside another is a shade stronger. */
const Block = ({ icon, nodes }: { icon: ReactNode; nodes: readonly FlowNode[] }) => (
  <span className='flex shrink-0 items-center rounded-[0.8125rem] bg-foreground/5 p-[0.1875rem]'>
    <span className={cn(nodeClassName, 'text-foreground-muted')}>{icon}</span>
    <Nodes nodes={nodes} />
  </span>
)

const Node = ({ node }: { node: FlowNode }) => {
  if (node.kind === 'step') return <Step uses={node.uses} />
  const Icon = node.kind === 'machines' ? workflowTypeIcons[node.machineType] : blockIcons.forEach
  return (
    <Block
      icon={<Icon className={iconClassName} />}
      nodes={node.nodes}
    />
  )
}

const Nodes = ({ nodes }: { nodes: readonly FlowNode[] }) =>
  nodes.map(node => (
    <span
      key={node.id}
      className='flex shrink-0 items-center'
    >
      <Line />
      <Node node={node} />
    </span>
  ))

/** The workflow of a common job as the canvas draws it, small: how it starts, its steps and the blocks around them. */
export const StarterFlowPicture = ({ id, notScheduled }: { id: StarterId; notScheduled: boolean }) => {
  const { scheduled, nodes } = starterFlow(id)
  const ClockIcon = notScheduled ? IconClockOff : IconClock
  const StartIcon = scheduled ? ClockIcon : IconPlayerPlay
  return (
    <span
      aria-hidden='true'
      className='flex h-10 min-w-0 items-center overflow-hidden'
    >
      <span
        className={cn(
          nodeClassName,
          'rounded-full border',
          scheduled && notScheduled
            ? 'border-dashed border-control-edge text-foreground-muted'
            : 'border-primary/45 text-primary'
        )}
      >
        <StartIcon className={iconClassName} />
      </span>
      <Nodes nodes={nodes} />
    </span>
  )
}
