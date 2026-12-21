import { describe, expect, it } from 'vitest'
import { hasRegistryAccess, registryAccess, registryApkList } from './registry-access'

describe('registry access', () => {
  it('lists every APK with review actions for reviewers and usable APKs for everyone else', () => {
    expect(registryApkList({ library: true, review: true, templates: false })).toBe('review')
    expect(registryApkList({ library: false, review: true, templates: false })).toBe('review')
    expect(registryApkList({ library: true, review: false, templates: true })).toBe('library')
    expect(registryApkList({ library: false, review: false, templates: true })).toBeNull()
  })
  it('opens the page for anyone with one of its lists', () => {
    expect(hasRegistryAccess({ library: false, review: false, templates: true })).toBe(true)
    expect(hasRegistryAccess({ library: false, review: false, templates: false })).toBe(false)
  })
  it('derives access from permissions and the administrator flag', () => {
    expect(registryAccess({}, false)).toEqual({ library: false, review: false, templates: false })
    expect(registryAccess({ 'apks:review': true }, false)).toEqual({ library: false, review: true, templates: false })
    expect(registryAccess({ 'applications:create': true }, false)).toEqual({
      library: true,
      review: false,
      templates: false
    })
    expect(registryAccess({}, true).library).toBe(true)
  })
  it('opens templates for people who may create machines while the feature is on', () => {
    const creator = { 'virtual-machines:view': true, 'virtual-machines:create': true }
    expect(registryAccess(creator, false, true).templates).toBe(true)
    expect(registryAccess(creator, false, false).templates).toBe(false)
    expect(registryAccess({ 'virtual-machines:create': true }, false, true).templates).toBe(false)
  })
})
