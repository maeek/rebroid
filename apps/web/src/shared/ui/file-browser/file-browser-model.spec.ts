import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  childPath,
  crumbsOf,
  fileEntryDetail,
  fileNameError,
  filterAndSortFiles,
  itemLabel,
  type FileBrowserTranslator
} from './file-browser-model'
import type { FileEntry } from './file-source'
import type { Locale } from '@/i18n/locales'

const translator = (locale: Locale) =>
  createTranslator({
    locale,
    messages: loadMessages(locale),
    namespace: 'sharedUi.fileBrowser'
  }) as unknown as FileBrowserTranslator
const t = translator('en')

const fileEntry = (override: Partial<FileEntry>): FileEntry => ({
  name: 'file.txt',
  path: '/data/file.txt',
  type: 'file',
  sizeBytes: 2048,
  modifiedAt: null,
  itemCount: null,
  ...override
})

describe('file browser model', () => {
  it('builds the path bar from the innermost root, with the names of known places', () => {
    const roots = [
      { path: '/data', label: 'App data' },
      { path: '/data/media/0', label: 'Internal storage' }
    ]
    const places = [{ path: '/data/media/0/Download', label: 'Downloads' }]
    expect(crumbsOf('/data/downloads/screens', roots, places)).toEqual([
      { path: '/data', label: 'App data' },
      { path: '/data/downloads', label: 'downloads' },
      { path: '/data/downloads/screens', label: 'screens' }
    ])
    expect(crumbsOf('/data/media/0/Download/a', roots, places).map(({ label }) => label)).toEqual([
      'Internal storage',
      'Downloads',
      'a'
    ])
    expect(crumbsOf('/data/media/01', roots, places).map(({ label }) => label)).toEqual(['App data', 'media', '01'])
  })

  it('builds the path bar of paths below a folder without one', () => {
    const roots = [{ path: '', label: 'Home folder' }]
    expect(crumbsOf('', roots)).toEqual(roots)
    expect(crumbsOf('Downloads/a', roots)).toEqual([
      { path: '', label: 'Home folder' },
      { path: 'Downloads', label: 'Downloads' },
      { path: 'Downloads/a', label: 'a' }
    ])
    expect(crumbsOf('Downloads/a', [{ path: 'Downloads', label: 'Downloads' }]).map(({ path }) => path)).toEqual([
      'Downloads',
      'Downloads/a'
    ])
    expect([childPath('', 'a'), childPath('a', 'b')]).toEqual(['a', 'a/b'])
  })

  it('formats directory and file details', () => {
    expect(itemLabel(t, null)).toBe('Folder')
    expect(itemLabel(t, 1)).toBe('1 item')
    expect(itemLabel(t, 2)).toBe('2 items')
    expect(fileEntryDetail(t, fileEntry({ type: 'directory', itemCount: 3, sizeBytes: null }))).toBe('3 items')
    expect(fileEntryDetail(t, fileEntry({ type: 'directory', itemCount: null, sizeBytes: null }))).toBe('Folder')
    expect(fileEntryDetail(t, fileEntry({ type: 'file', sizeBytes: 2048 }))).toBe('2 KB')
    expect(fileEntryDetail(t, fileEntry({ type: 'file', sizeBytes: null }))).toBe('—')
  })

  it('counts folder items with the Polish plural forms', () => {
    const pl = translator('pl')
    expect([1, 2, 5, 22].map(count => itemLabel(pl, count))).toEqual([
      '1 element',
      '2 elementy',
      '5 elementów',
      '22 elementy'
    ])
    expect(fileEntryDetail(pl, fileEntry({ type: 'file', sizeBytes: 1536 }), 'pl')).toBe('1,5 KB')
  })

  it('validates names before a create or rename request', () => {
    expect(fileNameError(t, 'Reports')).toBeNull()
    expect(fileNameError(t, '../Reports')).toBe('Names cannot contain path separators.')
    expect(fileNameError(t, '..')).toBe('Choose a different name.')
    expect(fileNameError(t, 'line\nbreak')).toBe('Names cannot contain control characters.')
  })

  it('filters by filename and sorts folders before files', () => {
    const files = [
      fileEntry({ name: 'zeta.txt', path: '/data/zeta.txt', sizeBytes: 1 }),
      fileEntry({ name: 'Alpha', path: '/data/Alpha', type: 'directory', sizeBytes: null }),
      fileEntry({ name: 'ALPINE.png', path: '/data/ALPINE.png', sizeBytes: 5 })
    ]

    expect(
      filterAndSortFiles({ files, query: 'alp', sort: 'name', direction: 'asc', locale: 'en' }).map(file => file.name)
    ).toEqual(['Alpha', 'ALPINE.png'])
    expect(filterAndSortFiles({ files, query: '', sort: 'size', direction: 'desc', locale: 'en' })[0]?.name).toBe(
      'Alpha'
    )
  })

  it('preserves natural ordering, nulls and stable ties across all file views without mutating the response', () => {
    const files = ['log10', 'Lóg02', 'log2', 'log1', 'Logs', 'logs'].map((name, i) =>
      fileEntry({
        name,
        path: '/data/' + name,
        type: i < 4 ? 'file' : 'directory',
        sizeBytes: [20, 10, 10, 0, null, null][i],
        modifiedAt: [null, '2026-02-01', '2026-02-01', '2026-10-01', null, null][i]
      })
    )
    Object.freeze(files)
    const expected = {
      name: { asc: [4, 5, 3, 1, 2, 0], desc: [4, 5, 0, 1, 2, 3] },
      size: { asc: [4, 5, 3, 1, 2, 0], desc: [4, 5, 0, 1, 2, 3] },
      modified: { asc: [4, 5, 0, 1, 2, 3], desc: [4, 5, 3, 1, 2, 0] }
    }
    for (const sort of ['name', 'size', 'modified'] as const) {
      for (const direction of ['asc', 'desc'] as const) {
        expect(filterAndSortFiles({ files, query: '', sort, direction, locale: 'en' })).toEqual(
          expected[sort][direction].map(index => files[index])
        )
      }
    }
  })

  it('puts hidden names after the others of their kind where the source wants it', () => {
    const files = ['.bashrc', 'a.txt', '.config', 'b'].map((name, i) =>
      fileEntry({ name, path: name, type: i < 2 ? 'file' : 'directory', sizeBytes: i < 2 ? i : null })
    )
    const names = (sort: 'name' | 'size', direction: 'asc' | 'desc', hiddenLast?: boolean) =>
      filterAndSortFiles({ files, query: '', sort, direction, locale: 'en', hiddenLast }).map(({ name }) => name)
    expect(names('name', 'asc', true)).toEqual(['b', '.config', 'a.txt', '.bashrc'])
    expect(names('name', 'desc', true)).toEqual(['b', '.config', 'a.txt', '.bashrc'])
    expect(names('size', 'asc', true).slice(2)).toEqual(['.bashrc', 'a.txt'])
    expect(names('name', 'asc')).toEqual(['.config', 'b', '.bashrc', 'a.txt'])
  })
})
