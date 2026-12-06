import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'

// Swagger UI supplies immutable operation records and layout actions through its onComplete callback.
type Operation = {
  get(key: 'method' | 'path'): string
  get(key: 'operation'): unknown
  getIn(path: ['operation', string]): string | undefined
}
type OperationTag = { get(key: 'operations'): { forEach: (visit: (operation: Operation) => void) => void } }
export type PlaygroundSystem = {
  specSelectors: { taggedOperations(): { forEach: (visit: (group: OperationTag, tag: string) => void) => void } }
  fn: { opId(operation: unknown, path: string, method: string): string }
  layoutActions: {
    show(key: string[], shown: boolean): void
    scrollTo(key: string[]): void
    scrollToVirtualizedOperation(key: string[]): void
  }
}

export function apiOperationResults(system: PlaygroundSystem, query: string): LocalSearchItem[] {
  const term = query.trim().toLocaleLowerCase()
  const items: LocalSearchItem[] = []
  system.specSelectors.taggedOperations().forEach((group, tag) => {
    group.get('operations').forEach(operation => {
      const method = operation.get('method')
      const path = operation.get('path')
      const title = method.toUpperCase() + ' ' + path
      const summary = operation.getIn(['operation', 'summary'])
      const detail = summary ? tag + ' · ' + summary : tag
      if (term && !(title + ' ' + detail).toLocaleLowerCase().includes(term)) return

      const id =
        operation.getIn(['operation', '__originalOperationId']) ??
        operation.getIn(['operation', 'operationId']) ??
        system.fn.opId(operation.get('operation'), path, method)
      const key = ['operations', tag, id]
      items.push({
        key: title,
        title,
        detail,
        open: () => {
          system.layoutActions.show(['operations-tag', tag], true)
          system.layoutActions.show(key, true)
          system.layoutActions.scrollTo(key)
          system.layoutActions.scrollToVirtualizedOperation(key)
        }
      })
    })
  })
  return items
}
