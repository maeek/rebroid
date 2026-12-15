'use client'

import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import type { ActionResult } from '@/shared/actions/action-result'
import type { SavedShortcut, ShortcutScope } from '@/shared/contracts/workflow-shortcut'

const deniedCodes = ['unauthenticated', 'forbidden', 'not_found']

type ShortcutPage = { items: SavedShortcut[]; complete: boolean }
type Mode = 'limited' | 'all'

const shortcutListLimit = (scope: ShortcutScope) => (scope === 'all' ? 4 : 2)

const isDenied = (cause: unknown) => cause instanceof ActionResultError && deniedCodes.includes(cause.failure.code)

function loadFailure(
  initial: ActionResult<SavedShortcut[]>,
  query: { isError: boolean; error: unknown; isFetched: boolean }
): unknown {
  if (query.isError) return query.error
  if (!initial.ok && !query.isFetched) return new ActionResultError(initial.error)
  return undefined
}

/**
 * The listed shortcuts: the server-rendered `initial` page, replaced by a fresh page whenever `initial` changes, and
 * by a full read when the person asks for more. Local saves and removals edit the cached page in place.
 */
export function useShortcutListItems({
  scope,
  ownerId,
  initial
}: {
  scope: ShortcutScope
  ownerId: string
  initial: ActionResult<SavedShortcut[]>
}) {
  const t = useTranslations('shortcuts.list')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const limit = shortcutListLimit(scope)
  const [version, setVersion] = useState(0)
  const [mode, setMode] = useState<Mode>('limited')
  const [expanded, setExpanded] = useState(false)
  useValueChange([initial], () => {
    // A new key drops the read still in flight, so it cannot overwrite the fresh server data.
    setVersion(current => current + 1)
    setMode('limited')
    if (initial.ok) setExpanded(false)
  })
  const queryKey = ['shortcuts', 'list', ownerId, scope, version, mode] as const
  const list = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<ShortcutPage> => {
      const query = new URLSearchParams({ scope })
      if (mode === 'limited') query.set('limit', String(limit + 1))
      const items = await getBff<SavedShortcut[]>(`/api/bff/shortcuts?${query}`, signal)
      return { items, complete: mode === 'all' || items.length <= limit }
    },
    initialData:
      mode === 'limited' && initial.ok ? { items: initial.data, complete: initial.data.length <= limit } : undefined,
    enabled: mode === 'all',
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false
  })
  const items = list.data?.items ?? []
  const failure = loadFailure(initial, list)
  const showAll = expanded && !list.isPlaceholderData
  const fullyLoaded = !list.isPlaceholderData && !!list.data?.complete

  function reload(expand: boolean) {
    if (expand && mode !== 'all') {
      setMode('all')
      setExpanded(true)
      return
    }
    void list.refetch()
  }
  function updateItems(update: (current: SavedShortcut[]) => SavedShortcut[]) {
    queryClient.setQueryData<ShortcutPage>(queryKey, current => ({
      complete: current?.complete ?? fullyLoaded,
      items: update(current?.items ?? items)
    }))
  }

  return {
    /** Changes whenever fresh server data replaces the list. */
    version,
    limit,
    items,
    error: failure === undefined ? '' : failureText.message(failure, t('loadFailed')),
    denied: failure !== undefined && isDenied(failure),
    loading: list.isFetching,
    expanded: showAll,
    fullyLoaded,
    setExpanded,
    reload,
    updateItems
  }
}
