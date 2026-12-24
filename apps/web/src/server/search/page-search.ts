import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasSearchableList } from '@/shared/navigation/navigation'
import { pageResultLimit, type SearchUser } from './source'
import { pageSearchSources } from './sources'
import type { WorkspacePageSearchQuery } from '@/shared/contracts/workspace-search'

/** Searches the list on the current page, with that page's filters, for the workspace search menu. */
export async function searchWorkspacePage(user: SearchUser, { pathname, params, q }: WorkspacePageSearchQuery) {
  const source = hasSearchableList(pathname) ? pageSearchSources.find(({ matches }) => matches(pathname)) : undefined
  if (!source) throw new PublicActionError('This page has no searchable list.', { code: 'not_found', status: 404 })
  const query = new URLSearchParams(params)
  query.set('q', q)
  query.set('page', '1')
  query.set('pageSize', String(pageResultLimit))
  const current = Object.fromEntries([...query.keys()].map(key => [key, query.get(key) ?? '']))
  return source.read(user, pathname, current)
}
