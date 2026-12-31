import { applyRedroidDisplayContainerArgs } from '@rebroid/core/android/redroid-runtime'
import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { applicationPreview } from '@/shared/testing/application-preview'
import { buildCreateApplicationInput, getInitialCreateAppFormValues } from '../create/create-app-form-model'
import {
  describeDefinitionError,
  parseDeviceDefinition,
  serializeDeviceDefinition,
  toCreateFormValues,
  type DeviceDefinition,
  type DeviceDefinitionFieldAccess
} from './device-definition'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'applications.definition' })
const header = 'apiVersion: rebroid.io/device/v1\nkind: ManagedDevice\n'
const signal = `${header}metadata:
  name: Signal
spec:
  runtime:
    image: redroid/redroid:14.0.0-latest
    args: "androidboot.redroid_width=1080"
    resources: { memoryMb: 2048, cpus: 2 }
  apk:
    package: org.thoughtcrime.securesms
    sha256: ${'3F'.repeat(32)}
    fileName: Signal-7.21.apk
  network:
    firewall: true
    allowInternet: false
    allowCidrs: [10.20.0.0/16]
  session:
    idleTimeout: 15m
`

describe('parseDeviceDefinition', () => {
  it('accepts a file without metadata or spec, and each section on its own', () => {
    expect(parseDeviceDefinition(header)).toEqual({ ok: true, definition: {} })
    expect(parseDeviceDefinition(`${header}metadata:\n  name: Bare\n`)).toEqual({
      ok: true,
      definition: { name: 'Bare' }
    })
    expect(parseDeviceDefinition(`${header}spec:\n  runtime:\n    image: custom/android\n`)).toEqual({
      ok: true,
      definition: { runtime: { image: 'custom/android' } }
    })
    expect(parseDeviceDefinition(`${header}spec:\n  apk:\n    fileName: App.apk\n`)).toEqual({
      ok: true,
      definition: { apk: { fileName: 'App.apk' } }
    })
    expect(parseDeviceDefinition(`${header}spec:\n  network:\n    allowCidrs: []\n`)).toEqual({
      ok: true,
      definition: { network: { allowCidrs: [] } }
    })
    expect(parseDeviceDefinition(`${header}spec:\n  session: {}\n`)).toEqual({ ok: true, definition: { session: {} } })
    expect(parseDeviceDefinition(`${header}spec:\n  network:\n    egressGateway: Sweden VPN\n`)).toEqual({
      ok: true,
      definition: { network: { egressGateway: 'Sweden VPN' } }
    })
  })

  it.each([
    ['invalid YAML', `${header}spec: [unclosed\n`, /not valid YAML/],
    ['a wrong apiVersion', signal.replace('rebroid.io/device/v1', 'rebroid.io/device/v2'), /not a Rebroid device/],
    ['an automation', signal.replace('kind: ManagedDevice', 'kind: Automation'), /not a Rebroid device/],
    ['a list instead of a document', '- a\n- b\n', /not a Rebroid device/],
    ['an empty file', '', /empty/],
    ['several documents', `${signal}---\n${signal}`, /several YAML documents/],
    ['an unknown top-level key', `${header}status: running\n`, /Unknown key status\./],
    ['an unknown nested key', signal.replace('cpus: 2', 'cpu: 2'), /Unknown key spec\.runtime\.resources\.cpu\./],
    [
      'a wrong value type',
      signal.replace('firewall: true', 'firewall: yes please'),
      /spec\.network\.firewall: expected boolean/
    ],
    [
      'a list item of the wrong type',
      signal.replace('[10.20.0.0/16]', '[1]'),
      /spec\.network\.allowCidrs\[0\]: expected string/
    ],
    [
      'a bare number timeout',
      signal.replace('idleTimeout: 15m', 'idleTimeout: 900'),
      /spec\.session\.idleTimeout: expected string/
    ],
    [
      'an unreadable duration',
      signal.replace('idleTimeout: 15m', 'idleTimeout: soon'),
      /spec\.session\.idleTimeout: use a duration/
    ],
    ['a malformed hash', signal.replace('3F'.repeat(32), 'abc'), /spec\.apk\.sha256: expected a 64-character/],
    ['an oversized file', `${signal}# ${'x'.repeat(70 * 1024)}\n`, /larger than 64 KB/],
    [
      'an alias bomb',
      [
        `${header}spec:`,
        '  runtime:',
        '    a: &a [x, x, x, x, x, x, x, x]',
        '    b: &b [*a, *a, *a, *a, *a, *a, *a, *a]',
        '    c: &c [*b, *b, *b, *b, *b, *b, *b, *b]',
        '    d: [*c, *c, *c, *c, *c, *c, *c, *c]\n'
      ].join('\n'),
      /too many YAML aliases/
    ]
  ])('rejects %s', (_case, text, message) => {
    const result = parseDeviceDefinition(text)
    expect(result.ok).toBe(false)
    expect(result.ok ? '' : describeDefinitionError(t, result.error)).toMatch(message)
  })
})

const storedDevice: AndroidApplication = {
  ...applicationPreview,
  id: '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111',
  name: 'Signal',
  ownerUserId: 'owner-1',
  status: { ...applicationPreview.status, currentStatus: 'running', lifecycleStage: 'ready', message: 'Ready' },
  runtime: {
    ...applicationPreview.runtime,
    image: 'redroid/redroid:14.0.0-latest',
    containerId: 'c'.repeat(64),
    containerArgs:
      'androidboot.use_memfd=true androidboot.redroid_width=1600 androidboot.redroid_height=2560 androidboot.redroid_dpi=320 androidboot.redroid_gpu_mode=host androidboot.redroid_gpu_node=/dev/dri/renderD128 ro.foo=bar',
    adbPort: 5555,
    inactivityTimeoutSeconds: -1,
    resources: { memoryLimitMb: 2048, cpuLimitCpus: 1.5 }
  },
  network: {
    ...applicationPreview.network,
    policy: { enabled: true, allowInternet: false, allowCidrs: ['10.20.0.0/16'], result: null, appliedAt: null }
  },
  apk: {
    filePath: '/data/apks/signal.apk',
    originalName: 'Signal-7.21.apk',
    packageName: 'org.thoughtcrime.securesms',
    uploadedApkId: '7c1b3c55-8d7e-4b8c-8f63-5b7c1f9a2e10'
  }
}

const defaults = getInitialCreateAppFormValues({
  defaultContainerImage: 'redroid/redroid:13.0.0',
  defaultInactivityTimeoutSeconds: 600
} as OrchestratorUiSettings)
const fullAccess: DeviceDefinitionFieldAccess = {
  canChangeBaseImage: true,
  canChangeContainerArgs: true,
  canChangeResources: true,
  canChangeSessionLimit: true,
  firewallEnabled: true,
  canConfigureEgress: true,
  canUseInternet: true,
  egressGatewaysEnabled: true,
  canUseEgressGateways: true,
  egressGateways: [
    { id: 'gw-se', name: 'Sweden VPN', state: 'connected' },
    { id: 'gw-nl', name: 'Netherlands', state: 'tunnel-down' }
  ]
}
const isRedroidImage = (image: string) => image.startsWith('redroid/')
const formValues = (definition: DeviceDefinition, access = fullAccess) =>
  toCreateFormValues(definition, { defaults, access, isRedroidImage })

describe('toCreateFormValues', () => {
  it('names the settings the file filled, leaving out locked ones', () => {
    const definition: DeviceDefinition = {
      name: 'Signal',
      runtime: { image: 'custom/android:14', args: 'ro.foo=bar', resources: { cpus: 2 } },
      network: { allowCidrs: [], egressGateway: 'Sweden VPN' },
      session: { idleTimeoutSeconds: 60 }
    }
    expect(formValues(definition).applied).toEqual([
      'name',
      'image',
      'args',
      'resources',
      'network',
      'route',
      'timeout'
    ])
    const locked = { ...fullAccess, canChangeResources: false, canConfigureEgress: false, canChangeSessionLimit: false }
    expect(formValues(definition, locked).applied).toEqual(['name', 'image', 'args'])
  })

  it('fills the name, image, resources, idle timeout and network settings', () => {
    const { values, notApplied } = formValues({
      name: 'Signal',
      runtime: { image: 'custom/android:14', resources: { memoryMb: 2048, cpus: 1.5 } },
      network: { firewall: false, allowInternet: true, allowCidrs: ['10.20.0.0/16', '192.168.1.0/24'] },
      session: { idleTimeoutSeconds: -1 }
    })
    expect(notApplied).toEqual([])
    expect(values).toEqual({
      ...defaults,
      name: 'Signal',
      containerImage: 'custom/android:14',
      memoryLimitMb: '2048',
      cpuLimitCpus: '1.5',
      inactivityTimeoutSeconds: '-1',
      networkPolicyEnabled: false,
      networkPolicyAllowInternet: true,
      networkPolicyAllowCidrs: ['10.20.0.0/16', '192.168.1.0/24']
    })
  })

  it('keeps arguments for other images as written', () => {
    const args = 'androidboot.redroid_width=720 --flag "two words"'
    const { values } = formValues({ runtime: { image: 'custom/android', args } })
    expect(values).toMatchObject({
      customContainerArgs: args,
      redroidDisplayProfileId: defaults.redroidDisplayProfileId,
      redroidExtraArgs: ''
    })
  })

  it('keeps locked fields at their defaults and reports each value that was not applied', () => {
    const { values, notApplied } = formValues(
      {
        name: 'Locked',
        runtime: { image: 'custom/android', args: 'ro.foo=bar', resources: { memoryMb: 2048, cpus: 2 } },
        network: { firewall: false, allowInternet: true, allowCidrs: ['10.0.0.0/8'] },
        session: { idleTimeoutSeconds: 900 }
      },
      {
        ...fullAccess,
        canChangeBaseImage: false,
        canChangeContainerArgs: false,
        canChangeResources: false,
        canChangeSessionLimit: false,
        canUseInternet: false
      }
    )
    expect(values).toEqual({ ...defaults, name: 'Locked', networkPolicyAllowCidrs: ['10.0.0.0/8'] })
    expect(notApplied).toEqual([
      {
        setting: 'spec.runtime.image',
        value: 'custom/android',
        reason: 'image'
      },
      { setting: 'spec.runtime.args', value: 'ro.foo=bar', reason: 'args' },
      {
        setting: 'spec.runtime.resources.memoryMb',
        value: '2048',
        reason: 'resources'
      },
      { setting: 'spec.runtime.resources.cpus', value: '2', reason: 'resources' },
      {
        setting: 'spec.network.firewall',
        value: 'false',
        reason: 'internet'
      },
      {
        setting: 'spec.network.allowInternet',
        value: 'true',
        reason: 'internet'
      },
      { setting: 'spec.session.idleTimeout', value: '15m', reason: 'session' }
    ])
  })
})

describe('device definition round trip', () => {
  it('creates the same runtime arguments as the device it was exported from', () => {
    const image = 'redroid/redroid:14.0.0-latest'
    const createdArgs = applyRedroidDisplayContainerArgs(image, 'phone-qhd-19-5-9', 'ro.foo=bar --name "My device"')
    const device = {
      ...storedDevice,
      runtime: {
        ...storedDevice.runtime,
        image,
        // The orchestrator adds the host's rendering arguments when it starts the device.
        containerArgs: `${createdArgs} androidboot.redroid_gpu_mode=host ro.boot.redroid_gpu_node=/dev/dri/renderD128`
      }
    }
    const parsed = parseDeviceDefinition(serializeDeviceDefinition(device, null))
    if (!parsed.ok) throw new Error(parsed.error.key)
    const { values } = formValues(parsed.definition)
    expect(values.redroidDisplayProfileId).toBe('phone-qhd-19-5-9')
    const input = buildCreateApplicationInput({
      ...fullAccess,
      canConfigureEgress: true,
      customDisplayConfig: undefined,
      isRedroidRuntime: true,
      runtimeKind: 'redroid',
      trimmedName: values.name,
      uploadedApk: null,
      values
    })
    expect(input.containerArgs).toBe(createdArgs)
  })
})
