import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { useBuildIssueText } from './use-build-issue-text'

describe('build issue text', () => {
  it('lists missing context paths in a sentence', () => {
    const { result } = renderHook(() => useBuildIssueText())
    expect(result.current({ code: 'missingContextFiles', paths: ['apks/GmsCore.apk', 'permissions/microg.xml'] })).toBe(
      'Missing build context files: apks/GmsCore.apk, permissions/microg.xml.'
    )
  })

  it('counts directory uploads with the plural forms of the active language', () => {
    const { result } = renderHook(() => useBuildIssueText(), { wrapper: withIntl('pl') })
    expect(result.current({ code: 'directoryUploads', count: 1 })).toBe(
      'Odwołania do katalogów prześlą 1 plik lokalny.'
    )
    expect(result.current({ code: 'directoryUploads', count: 3 })).toBe(
      'Odwołania do katalogów prześlą 3 pliki lokalne.'
    )
    expect(result.current({ code: 'directoryUploads', count: 5 })).toBe(
      'Odwołania do katalogów prześlą 5 plików lokalnych.'
    )
  })
})
