'use client'

import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'

/** A section title's place while it loads. */
export const TitleSkeleton = ({ width = 'w-32' }: { width?: string }) => (
  <Skeleton
    as='span'
    className={cn('block h-5', width)}
  />
)

/** A panel of label and value pairs, with an optional action in its heading. */
export const FieldsPanelSkeleton = ({
  fields,
  titleWidth,
  action = false
}: {
  fields: number
  titleWidth?: string
  action?: boolean
}) => (
  <Section
    surface='panel'
    title={<TitleSkeleton width={titleWidth} />}
    actions={action ? <Skeleton className='h-8 w-28' /> : undefined}
  >
    <DetailFields
      loading
      fields={loadingDetailFields(fields)}
    />
  </Section>
)

const codeWidths = [
  'w-1/3',
  'w-1/2',
  'w-2/5',
  'w-3/5',
  'w-1/2',
  'w-2/3',
  'w-1/4',
  'w-1/2',
  'w-3/5',
  'w-1/3',
  'w-2/5',
  'w-1/4'
]

/** A code editor in its panel: a heading with its actions and indented lines. */
export const CodePanelSkeleton = () => (
  <Section
    surface='panel'
    title={<TitleSkeleton width='w-28' />}
    actions={<Skeleton className='h-8 w-24' />}
  >
    <div className='grid gap-2 rounded-control bg-surface-editor p-4'>
      {codeWidths.map((width, index) => (
        <Skeleton
          key={index}
          className={cn('h-3.5', width, index % 3 !== 0 && 'ml-6')}
        />
      ))}
    </div>
  </Section>
)

/** A table on the page: its search row and rows of cells. */
export const TableSkeleton = ({ rows = 8 }: { rows?: number }) => (
  <div
    aria-hidden='true'
    className='grid gap-3'
  >
    <div className='flex gap-2'>
      <Skeleton className='h-9 w-64 max-w-full' />
      <Skeleton className='h-9 w-24' />
    </div>
    <div className='grid gap-px overflow-hidden rounded-panel'>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className='flex items-center gap-4 bg-surface px-4 py-3'
        >
          <Skeleton className='h-4 w-28' />
          <Skeleton className='h-4 w-48 max-w-[40%]' />
          <Skeleton className='ml-auto h-3.5 w-20' />
        </div>
      ))}
    </div>
  </div>
)

/** The rows of a table whose columns are known already. */
export const TableRowsSkeleton = ({ columns, rows = 3 }: { columns: number; rows?: number }) =>
  Array.from({ length: rows }, (_, row) => (
    <TableRow
      key={row}
      className='hover:bg-transparent'
    >
      {Array.from({ length: columns }, (__, column) => (
        <TableCell
          key={column}
          className='px-4 py-3'
        >
          <Skeleton className='h-5 w-24 max-w-full' />
        </TableCell>
      ))}
    </TableRow>
  ))

/** Settings: a heading over a panel of rows, each a label, its description and a control. */
export const SettingsSkeleton = ({ groups = [3, 2] }: { groups?: number[] }) => (
  <div
    aria-hidden='true'
    className='grid gap-6'
  >
    {groups.map((rows, group) => (
      <div
        key={group}
        className='grid gap-3'
      >
        <Skeleton className='ml-1 h-5 w-36' />
        <div className='grid divide-y divide-surface-border/45 rounded-panel bg-surface'>
          {Array.from({ length: rows }, (_, row) => (
            <div
              key={row}
              className='grid gap-2 p-4'
            >
              <Skeleton className='h-4 w-32' />
              <Skeleton className='h-3 w-72 max-w-full' />
              <Skeleton className='mt-1 h-9 w-56 max-w-full' />
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
)

/** A detail page's heading badges while the resource loads. */
export const BadgesSkeleton = ({ count = 2 }: { count?: number }) => (
  <>
    {Array.from({ length: count }, (_, index) => (
      <Skeleton
        key={index}
        className={cn('h-5.5', index === 0 ? 'w-16' : 'w-12')}
      />
    ))}
  </>
)

/** The last breadcrumb, inline in the trail, while the resource's name loads. */
export const BreadcrumbSkeleton = () => (
  <Skeleton
    as='span'
    className='inline-block h-3.5 w-20 align-middle'
  />
)
