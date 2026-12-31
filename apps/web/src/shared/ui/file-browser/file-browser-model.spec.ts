import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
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
