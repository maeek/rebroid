'use client'

import { Badge } from '@/components/ui/badge'
import { DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { automationTagStyle } from './automation-tags'
import type { AutomationTag } from '@rebroid/core/automation/definition'

function AutomationTagBadge({ tag }: { tag: AutomationTag }) {
  return (
    <Badge
      variant='neutral'
      className='min-w-0 max-w-full border border-white/10 shadow-control'
      style={automationTagStyle(tag.color)}
    >
      <span className='truncate'>{tag.name}</span>
    </Badge>
  )
}

/** The tags of a workflow or a schedule in a grid: the first one, and how many more there are. */
export const AutomationTags = ({ tags }: { tags: readonly AutomationTag[] }) =>
  tags.length === 0 ? null : (
    <DataGridTags
      max={1}
      className='shrink-[2]'
      items={tags.map(tag => ({ key: tag.name, label: tag.name, node: <AutomationTagBadge tag={tag} /> }))}
    />
  )
