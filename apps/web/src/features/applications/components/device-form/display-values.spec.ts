import { describe, expect, it } from 'vitest'
import { displayValuesFromArgs, getDisplayConfig, withDisplayArgs } from './display-values'

describe('device display values', () => {
  it('names the profile that matches the stored arguments', () => {
    const values = displayValuesFromArgs(
      'androidboot.redroid_width=1080 androidboot.redroid_height=2340 androidboot.redroid_dpi=440'
    )
    expect(getDisplayConfig(values)).toEqual({ width: 1080, height: 2340, dpi: 440 })
    expect(values.redroidDisplayProfileId).not.toBe('custom')
  })

  it('reads an unmatched size as a custom display', () => {
    expect(
      displayValuesFromArgs('androidboot.redroid_width=900 androidboot.redroid_height=1600 androidboot.redroid_dpi=300')
    ).toEqual({
      redroidDisplayProfileId: 'custom',
      redroidCustomDisplayWidth: '900',
      redroidCustomDisplayHeight: '1600',
      redroidCustomDisplayDpi: '300'
    })
  })

  it('replaces only the size arguments and keeps the rest as written', () => {
    expect(
      withDisplayArgs('androidboot.redroid_fps=30 androidboot.redroid_width=1080 ro.debug="a b"', {
        width: 1600,
        height: 2560,
        dpi: 320
      })
    ).toBe(
      'androidboot.redroid_width=1600 androidboot.redroid_height=2560 androidboot.redroid_dpi=320 androidboot.redroid_fps=30 ro.debug="a b"'
    )
  })
})
