import { expect, it } from 'vitest'
import { rdpDesktopSize } from './rdp-desktop-size'

it('asks for even sizes within what a guest takes', () => {
  expect(rdpDesktopSize({ width: 1281, height: 721 })).toEqual({ width: 1280, height: 720 })
  expect(rdpDesktopSize({ width: 1024.8, height: 768 })).toEqual({ width: 1024, height: 768 })
  expect(rdpDesktopSize({ width: 375, height: 300 })).toEqual({ width: 640, height: 480 })
  expect(rdpDesktopSize({ width: 5120, height: 2880 })).toEqual({ width: 3840, height: 2160 })
})
