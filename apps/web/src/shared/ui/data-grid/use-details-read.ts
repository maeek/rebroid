'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'

/**
 * What the list does not know about the row whose details are open. It is read when they open, and again when `version`
 * changes: what the list knows and the answer depends on, such as the state of a container. Without a `url` there is
 * nothing to read.
 */
export const useDetailsRead = <Answer>(url: string | null, version = '') => {
  const { data, isError } = useQuery({
    queryKey: ['grid-details', url, version],
    queryFn: ({ signal }) => getBff<Answer>(url ?? '', signal),
    enabled: url !== null,
    retry: false,
    // The panel starts anew for every row, so this is only the same row as it was a moment ago.
    placeholderData: keepPreviousData
  })
  return { data, failed: isError && data === undefined }
}
