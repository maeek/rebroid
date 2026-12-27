import { FileBrowserList } from './file-browser-list'
import { crumbsOf } from './file-browser-model'
import { FileBrowserToolbar } from './file-browser-toolbar'
import type { FileSource } from './file-source'

const noop = () => undefined

/** A file browser before its source is known, in the same shape. */
export const FileBrowserLoading = ({
  start,
  roots,
  places,
  canCreateFolders = false,
  canUpload = false
}: Pick<FileSource, 'places' | 'roots' | 'start'> & { canCreateFolders?: boolean; canUpload?: boolean }) => (
  <div className='grid min-w-0 gap-4'>
    <FileBrowserToolbar
      places={places}
      crumbs={crumbsOf(start, roots, places && [...places.quick, ...places.more])}
      currentPath={start}
      disabled
      onCreateFolder={canCreateFolders ? noop : undefined}
      onPathChange={noop}
      onUpload={canUpload ? noop : undefined}
    />
    <FileBrowserList
      listing={{ files: [], loading: true, error: null, onRefresh: noop }}
      view={{ searchQuery: '', sort: 'name', sortDirection: 'asc', onSearchChange: noop, onSort: noop }}
      actions={{ onOpen: noop, onPrefetch: noop, onDownload: noop }}
    />
  </div>
)
