import { expect, it } from 'vitest'
import { parse } from 'yaml'
import { composePartIds, composeSnippet } from './compose-parts'

// That the parts fit the Compose files of Rebroid is checked by `pnpm test:compose`.

it('writes only what Rebroid gets where the part is no service of its own', () => {
  expect(composeSnippet(['local-libvirt'])).toBe(`services:
  rebroid:
    environment:
      LIBVIRT_LOCAL_HOST_ENABLED: "true"
    volumes:
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
      - /dev/dri:/dev/dri
    device_cgroup_rules: ['c 226:* rw']
`)
})

it('joins several parts into one file, in one order and without repeating a line', () => {
  const file = parse(composeSnippet(['ocr-sidecar', 'external-adb', 'display-sidecar']))
  expect(Object.keys(file.services)).toEqual(['rebroid', 'display-sidecar', 'external-adb', 'ocr-sidecar'])
  expect(file.services.rebroid.networks).toEqual(['default', 'external-adb'])
  expect(file.services.rebroid.environment).toEqual({
    EXTERNAL_ADB_BROKER_URL: 'http://external-adb:8000',
    OCR_SIDECAR_BASE_URL: 'http://ocr-sidecar:8100'
  })
  expect(file.networks).toEqual({ 'external-adb': null })
  expect(file.volumes).toEqual({ 'external-adb-keys': null })
})

it.each(composePartIds)('writes %s as valid YAML without empty sections', id => {
  const file = parse(composeSnippet([id]))
  expect(file.services.rebroid).toBeTruthy()
  for (const section of Object.values(file)) expect(section).toBeTruthy()
})
