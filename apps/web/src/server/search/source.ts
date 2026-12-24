import { getTranslations } from 'next-intl/server'
import 'server-only'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'
import type {
  WorkspaceCatalogArea,
  WorkspaceSearchCandidate,
  WorkspaceSearchItem
} from '@/shared/contracts/workspace-search'

export type SearchUser = Awaited<ReturnType<typeof getCurrentUserContext>>

/**
 * Search text the server writes in the request's language. The `area` names stay English identifiers, which the
 * search menu translates.
 */
export const searchText = async () => ({
  t: await getTranslations('shell.search.server'),
  appState: await getTranslations('applications.state.app'),
  externalState: await getTranslations('applications.state.external')
})
export type SearchText = Awaited<ReturnType<typeof searchText>>

/** One catalog that the workspace search covers. */
export interface WorkspaceSearchSource {
  area: WorkspaceCatalogArea
  allowed: (user: SearchUser) => boolean
  /**
   * Reads only while the feature that owns the catalog is on. Rejects with `IncompleteSearchError` when only part of
   * the catalog could be read.
   */
  read: (user: SearchUser, text: SearchText) => Promise<WorkspaceSearchCandidate[]>
}

export type PageSearchParams = Record<string, string>

/** Searches the lists on the pages it matches. */
export interface PageSearchSource {
  matches: (pathname: string) => boolean
  /** Checks for itself what the account may read. */
  read: (user: SearchUser, pathname: string, params: PageSearchParams) => Promise<WorkspaceSearchItem[]>
}

export const pageResultLimit = 8
