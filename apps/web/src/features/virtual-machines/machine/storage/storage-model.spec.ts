import { describe, expect, it } from 'vitest'
import {
  bytesFromGiB,
  checkpointNameProblem,
  isHostPath,
  resizeProblem,
  sourceText,
  suggestedCheckpointName
} from './storage-model'

describe('storage model', () => {
  it('reads sizes typed in GiB, rounded to whole MiB', () => {
    expect(bytesFromGiB('20')).toBe(20 * 1024 ** 3)
    expect(bytesFromGiB('1,5')).toBe(1.5 * 1024 ** 3)
    expect(bytesFromGiB('')).toBeNull()
    expect(bytesFromGiB('-1')).toBeNull()
  })

  it('only lets a disk grow', () => {
    expect(resizeProblem(10, 20)).toBe('notLarger')
    expect(resizeProblem(20, 20)).toBe('notLarger')
    expect(resizeProblem(30, 20)).toBeNull()
    expect(resizeProblem(null, 20)).toBe('invalid')
  })

  it('checks checkpoint names', () => {
    const taken = new Set(['cp-1'])
    expect(checkpointNameProblem('', taken)).toBe('required')
    expect(checkpointNameProblem('-bad', taken)).toBe('invalid')
    expect(checkpointNameProblem('cp-1', taken)).toBe('taken')
    expect(checkpointNameProblem('cp-2', taken)).toBeNull()
  })

  it('suggests a free checkpoint name from the time', () => {
    const at = new Date(2026, 11, 21, 15, 30)
    expect(suggestedCheckpointName(at, new Set())).toBe('cp-20261221-1530')
    expect(suggestedCheckpointName(at, new Set(['cp-20261221-1530']))).toBe('cp-20261221-1530-2')
  })

  it('accepts only absolute host paths without parent segments', () => {
    expect(isHostPath('/var/backups')).toBe(true)
    expect(isHostPath('backups')).toBe(false)
    expect(isHostPath('/var/../etc')).toBe(false)
  })

  it('describes a source by path, volume or network name', () => {
    expect(sourceText({ kind: 'file', path: '/a.qcow2' })).toBe('/a.qcow2')
    expect(sourceText({ kind: 'volume', pool: 'default', volume: 'a' })).toBe('default/a')
    expect(sourceText({ kind: 'network', protocol: 'rbd', name: 'pool/img' })).toBe('rbd://pool/img')
    expect(sourceText(null)).toBeNull()
  })
})
