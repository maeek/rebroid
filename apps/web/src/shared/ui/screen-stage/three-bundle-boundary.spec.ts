import { describe, expect, it } from 'vitest'
import { importersOf } from '@/test/source-files'

describe('three.js and the page bundles', () => {
  it('is imported by the emblem scene and its models alone', () => {
    const emblem = /^shared\/ui\/screen-stage\/(emblem-scene\.ts|emblem\/)/
    expect(importersOf(/from 'three['/]/).filter(file => !emblem.test(file))).toEqual([])
    expect(importersOf(/from '[^']*\/emblem\/[^']+'/)).toEqual(['shared/ui/screen-stage/emblem-scene.ts'])
  })

  it('reaches the browser only once an emblem asks for it', () => {
    // Types leave nothing behind in a bundle.
    expect(importersOf(/^import (?!type).*['"/]emblem-scene['"]/m)).toEqual([])
    expect(importersOf(/import\('\.\/emblem-scene'\)/)).toEqual(['shared/ui/screen-stage/machine-emblem.tsx'])
  })
})
