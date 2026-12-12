'use client'

import { Profiler, useCallback, useEffect, useMemo, useRef, useState, type ProfilerOnRenderCallback } from 'react'
import { useRouter } from 'next/navigation'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

type PerfRow = { id: string; name: string; state: string; image: string; sizeBytes: number; shortId: string }

type GridPerfProbe = { rowRenders: Map<string, number>; commits: { phase: string; duration: number }[] }

declare global {
  interface Window {
    __gridPerf?: GridPerfProbe
  }
}

const states = ['running', 'created', 'exited', 'paused']

const makeRows = (count: number): PerfRow[] =>
  Array.from({ length: count }, (_, index) => {
    const hex = (index * 2654435761).toString(16).padStart(12, '0').slice(-12)
    return {
      id: `row-${index}`,
      name: `rebroid-runtime-${index.toString().padStart(5, '0')}-${hex.slice(0, 8)}`,
      state: states[index % states.length],
      image: `docker.io/redroid/redroid:${12 + (index % 4)}.0.0-latest`,
      sizeBytes: 1_200_000_000 + ((index * 7919) % 900_000_000),
      shortId: hex
    }
  })

const probe = (): GridPerfProbe => {
  window.__gridPerf ??= { rowRenders: new Map(), commits: [] }
  return window.__gridPerf
}

/** Counts how often each row's cells render, so a test can assert that one toggle touches one row. */
const RowRenderProbe = ({ id }: { id: string }) => {
  if (typeof window !== 'undefined') {
    const { rowRenders } = probe()
    rowRenders.set(id, (rowRenders.get(id) ?? 0) + 1)
  }
  return null
}

const onRender: ProfilerOnRenderCallback = (_id, phase, actualDuration) => {
  probe().commits.push({ phase, duration: actualDuration })
}

const formatGb = (bytes: number) => `${(bytes / 1_000_000_000).toFixed(2)} GB`

/** A 10,000-row grid for measuring scroll, selection and render cost (`?editor=grid-performance&grouped=1`). */
const pageSize = 200

/** Simulates a cursor endpoint: pages arrive after a short delay, and one page can fail once to exercise retry. */
const usePagedRows = (all: PerfRow[], enabled: boolean, failPage: number | undefined) => {
  const [loaded, setLoaded] = useState(pageSize)
  const loadedRef = useRef(loaded)
  useEffect(() => {
    loadedRef.current = loaded
  }, [loaded])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const failedOnce = useRef(false)
  const inFlight = useRef(false)
  const onLoadMore = useCallback(() => {
    if (inFlight.current) return
    inFlight.current = true
    setLoading(true)
    window.setTimeout(() => {
      inFlight.current = false
      setLoading(false)
      const nextPage = loadedRef.current / pageSize + 1
      if (nextPage === failPage && !failedOnce.current) {
        failedOnce.current = true
        setFailed(true)
        return
      }
      setFailed(false)
      setLoaded(Math.min(loadedRef.current + pageSize, all.length))
    }, 300)
  }, [all.length, failPage])
  if (!enabled) return { rows: all, loadMore: undefined }
  return {
    rows: all.slice(0, loaded),
    loadMore: { hasMore: loaded < all.length, loading, failed, onLoadMore, total: all.length, itemLabel: 'containers' }
  }
}

export const DataGridPerformancePreview = ({
  grouped,
  count = 10_000,
  infinite = false,
  failPage
}: {
  grouped: boolean
  count?: number
  infinite?: boolean
  failPage?: number
}) => {
  const router = useRouter()
  const all = useMemo(() => makeRows(count), [count])
  const { rows: data, loadMore } = usePagedRows(all, infinite, failPage)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const columns = useMemo<DataGridColumnDef<PerfRow>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Container',
        size: 360,
        meta: { label: 'Container', mobile: 'title' },
        cell: ({ row }) => (
          <div className='grid gap-0.5'>
            <RowRenderProbe id={row.id} />
            <ResourceLink href={`#${row.original.id}`}>{row.original.name}</ResourceLink>
            <span className='text-xs text-foreground-muted'>{row.original.shortId}</span>
          </div>
        )
      },
      {
        id: 'state',
        accessorKey: 'state',
        header: 'State',
        size: 128,
        meta: { label: 'State', mobile: 'trailing' },
        cell: ({ row }) => <span className='text-sm'>{row.original.state}</span>
      },
      {
        id: 'image',
        accessorKey: 'image',
        header: 'Image',
        size: 288,
        meta: { label: 'Image', mobile: 'subtitle' },
        cell: ({ row }) => <ResourceLink href={`#${row.original.image}`}>{row.original.image}</ResourceLink>
      },
      {
        id: 'sizeBytes',
        accessorKey: 'sizeBytes',
        header: 'Size',
        size: 128,
        meta: { label: 'Size', mobile: 'hidden', kind: 'bytes' },
        cell: ({ row }) => formatGb(row.original.sizeBytes)
      },
      {
        id: 'shortId',
        accessorKey: 'shortId',
        header: 'ID',
        size: 160,
        meta: { label: 'ID', mobile: 'hidden', kind: 'id' },
        cell: ({ row }) => row.original.shortId
      }
    ],
    []
  )

  return (
    <StandardPage>
      <PageContent>
        <PageHeader
          title='Grid performance'
          description={`${count.toLocaleString()} generated rows${grouped ? ', grouped by state' : ''}.`}
        />
        <Profiler
          id='data-grid'
          onRender={onRender}
        >
          <DataGrid
            columns={columns}
            data={data}
            getRowId={row => row.id}
            getRowGroupLabel={grouped ? row => row.state : undefined}
            sorting={sorting}
            onSortingChange={setSorting}
            selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
            rowActivation={{ getLabel: row => row.name, onActivate: row => router.replace(`#${row.id}`) }}
            virtualized={{ label: 'Generated containers' }}
            loadMore={loadMore}
            fillPage
          />
        </Profiler>
      </PageContent>
    </StandardPage>
  )
}
