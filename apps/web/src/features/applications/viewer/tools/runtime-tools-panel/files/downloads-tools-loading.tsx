import { runtimeDownloadsPath } from './downloads-tools-section-model'
import { RuntimeFileList } from './runtime-file-list'
import { RuntimeFileToolbar } from './runtime-file-toolbar'

const noop = () => undefined

export const DownloadsToolsLoading = () => (
  <div className='grid min-w-0 gap-4'>
    <RuntimeFileToolbar
      canManageFiles
      currentPath={runtimeDownloadsPath}
      disabled
      onCreateFolder={noop}
      onPathChange={noop}
      onUpload={noop}
    />
    <RuntimeFileList
      canManageFiles
      listing={{ files: [], loading: true, error: null, onRefresh: noop }}
      view={{ searchQuery: '', sort: 'name', sortDirection: 'asc', onSearchChange: noop, onSort: noop }}
      actions={{
        onOpen: noop,
        onPrefetch: noop,
        onDownload: noop,
        onRename: noop,
        onDelete: noop
      }}
    />
  </div>
)
