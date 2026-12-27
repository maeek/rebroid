import { expect, it } from 'vitest'
import { createViewerTranslator } from '@/features/applications/viewer/viewer-translator.testing'
import { crumbsOf } from '@/shared/ui/file-browser/file-browser-model'
import { runtimeFileCanPreview, runtimeFileFolders } from './downloads-tools-section-model'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'

const runtimeFile = (name: string): ApplicationRuntimeFile => ({
  name,
  path: `/data/${name}`,
  type: 'file',
  sizeBytes: 2048,
  modifiedAt: null,
  itemCount: null
})

it('only offers bounded image formats for preview', () => {
  expect(runtimeFileCanPreview(runtimeFile('photo.JPEG'))).toBe(true)
  expect(runtimeFileCanPreview(runtimeFile('vector.svg'))).toBe(false)
  expect(runtimeFileCanPreview(runtimeFile('movie.mp4'))).toBe(false)
  expect(runtimeFileCanPreview({ ...runtimeFile('folder.png'), type: 'directory' })).toBe(false)
})

it('names the folders of a device, and hides what is above its internal storage', () => {
  const { start, roots, places } = runtimeFileFolders(createViewerTranslator('viewer.files'))
  const labels = (path: string) =>
    crumbsOf(path, roots, [...places.quick, ...places.more]).map(crumb => [crumb.path, crumb.label])
  expect(labels(start)).toEqual([
    ['/data/media/0', 'Internal storage'],
    ['/data/media/0/Download', 'Downloads']
  ])
  expect(labels('/data/media/0/DCIM/Camera').at(-2)).toEqual(['/data/media/0/DCIM', 'DCIM'])
  expect(labels('/data/data')).toEqual([
    ['/data', 'App data'],
    ['/data/data', 'data']
  ])
  expect(places.quick.map(({ label }) => label)).toEqual(['Downloads', 'Internal storage', 'App data'])
  expect(places.more.map(({ label }) => label)).toEqual(['Pictures', 'Movies', 'DCIM', 'Documents'])
})
