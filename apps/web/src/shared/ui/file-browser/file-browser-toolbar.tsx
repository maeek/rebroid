import type { Ref } from 'react'
import { IconChevronDown, IconChevronRight, IconFolder, IconFolderPlus, IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import type { FilePlace, FileSource } from './file-source'

/** Where the browser is, and what can be put there. */
export const FileBrowserToolbar = ({
  places,
  crumbs,
  currentPath,
  currentFolderRef,
  disabled = false,
  onCreateFolder,
  onPathChange,
  onUpload
}: {
  places?: FileSource['places']
  /** The folders from the topmost one to the open one. */
  crumbs: readonly FilePlace[]
  currentPath: string
  currentFolderRef?: Ref<HTMLSpanElement>
  disabled?: boolean
  /** Left out where the source makes no folders. */
  onCreateFolder?: () => void
  onPathChange: (path: string) => void
  /** Left out where the source takes no files. */
  onUpload?: () => void
}) => {
  const t = useTranslations('sharedUi.fileBrowser')

  return (
    <div className='grid min-w-0 gap-4'>
      {places ? (
        <nav
          aria-label={t('locationsLabel')}
          className='flex min-w-0 flex-wrap items-center gap-1'
        >
          {places.quick.map(({ path, label, Icon = IconFolder }) => {
            const selected = currentPath === path
            return (
              <Button
                key={path}
                type='button'
                size='sm'
                variant={selected ? 'secondary' : 'ghost'}
                aria-current={selected ? 'location' : undefined}
                disabled={disabled}
                onClick={() => onPathChange(path)}
              >
                <Icon className='size-4' />
                {label}
              </Button>
            )
          })}
          {places.more.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type='button'
                  size='sm'
                  variant='ghost'
                  disabled={disabled}
                >
                  {t('moreFolders')}
                  <IconChevronDown className='size-3.5' />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='start'>
                {places.more.map(location => (
                  <DropdownMenuItem
                    key={location.path}
                    aria-current={currentPath === location.path ? 'location' : undefined}
                    onClick={() => onPathChange(location.path)}
                  >
                    {location.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </nav>
      ) : null}
      <div className='flex min-w-0 flex-wrap items-center justify-between gap-3'>
        <nav
          aria-label={t('currentFolder')}
          className='min-w-0'
        >
          <ol className='flex min-w-0 flex-wrap items-center gap-x-1 text-sm'>
            {crumbs.map(({ label, path }, index) => (
              <li
                key={path}
                className='flex min-w-0 items-center gap-1'
              >
                {index > 0 ? (
                  <IconChevronRight
                    aria-hidden
                    className='size-3 shrink-0 text-foreground-muted'
                  />
                ) : null}
                {path === currentPath ? (
                  <span
                    ref={currentFolderRef}
                    className='min-w-0 break-all rounded-control px-1 font-medium focus-visible:ring-2 focus-visible:ring-ring'
                    aria-current='location'
                    tabIndex={-1}
                  >
                    {label}
                  </span>
                ) : (
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    className='h-auto min-w-0 whitespace-normal break-all px-1 text-left text-foreground-muted'
                    disabled={disabled}
                    onClick={() => onPathChange(path)}
                  >
                    {label}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </nav>
        <div className='flex flex-wrap gap-2'>
          {onCreateFolder ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              disabled={disabled}
              onClick={onCreateFolder}
            >
              <IconFolderPlus className='size-4' />
              {t('newFolder')}
            </Button>
          ) : null}
          {onUpload ? (
            <PageBarAction
              place='section'
              icon={IconUpload}
              label={t('upload')}
              name={t('uploadFiles')}
              disabled={disabled}
              onClick={onUpload}
            >
              <Button
                type='button'
                size='sm'
                disabled={disabled}
                onClick={onUpload}
              >
                <IconUpload className='size-4' />
                {t('uploadFiles')}
              </Button>
            </PageBarAction>
          ) : null}
        </div>
      </div>
    </div>
  )
}
