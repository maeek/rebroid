import { applyRedroidDisplayContainerArgs } from '@rebroid/core/android/redroid-runtime'
import { describe, expect, it } from 'vitest'
import { applicationPreview } from '@/shared/testing/application-preview'
import { buildCreateApplicationInput, getInitialCreateAppFormValues } from '../create/create-app-form-model'
import {
  parseDeviceDefinition,
  serializeDeviceDefinition,
  toCreateFormValues,
  type DeviceDefinition,
  type DeviceDefinitionFieldAccess
} from './device-definition'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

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
  it('reads every section of a complete file', () => {
    expect(parseDeviceDefinition(signal)).toEqual({
      ok: true,
      definition: {
        name: 'Signal',
        runtime: {
          image: 'redroid/redroid:14.0.0-latest',
          args: 'androidboot.redroid_width=1080',
          resources: { memoryMb: 2048, cpus: 2 }
        },
        apk: { package: 'org.thoughtcrime.securesms', sha256: '3f'.repeat(32), fileName: 'Signal-7.21.apk' },
        network: { firewall: true, allowInternet: false, allowCidrs: ['10.20.0.0/16'] },
        session: { idleTimeoutSeconds: 900 }
      }
    })
  })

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
    ['30s', 30],
    ['15m', 900],
    ['2h', 7200],
    ['1h30m', 5400],
    ['0s', 0],
    ['never', -1]
  ])('reads the idle timeout %s as %i seconds', (idleTimeout, seconds) => {
    expect(parseDeviceDefinition(`${header}spec:\n  session:\n    idleTimeout: ${idleTimeout}\n`)).toEqual({
      ok: true,
      definition: { session: { idleTimeoutSeconds: seconds } }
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
    expect(result.ok ? '' : result.error).toMatch(message)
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

const exportedArgs =
  'androidboot.use_memfd=true androidboot.redroid_width=1600 androidboot.redroid_height=2560 ' +
  'androidboot.redroid_dpi=320 ro.foo=bar'

describe('serializeDeviceDefinition', () => {
  it('writes the stored configuration as a device definition', () => {
    expect(serializeDeviceDefinition(storedDevice, 'ab'.repeat(32))).toBe(`apiVersion: rebroid.io/device/v1
kind: ManagedDevice
metadata:
  name: Signal
spec:
  runtime:
    image: redroid/redroid:14.0.0-latest
    args: ${exportedArgs}
    resources:
      memoryMb: 2048
      cpus: 1.5
  apk:
    package: org.thoughtcrime.securesms
    sha256: ${'ab'.repeat(32)}
    fileName: Signal-7.21.apk
  network:
    firewall: true
    allowInternet: false
    allowCidrs:
      - 10.20.0.0/16
  session:
    idleTimeout: never
`)
  })

  it('leaves out runtime state, ownership, profiles, files and transport', () => {
    const yaml = serializeDeviceDefinition(storedDevice, 'ab'.repeat(32))
    for (const excluded of [
      storedDevice.id,
      'owner-1',
      'running',
      'Ready',
      'c'.repeat(64),
      'inventory-worker',
      'inventory-data',
      'inventory-network',
      'qa',
      'persistent',
      '/data/apks',
      storedDevice.apk.uploadedApkId!,
      'webrtc',
      '5555',
      'gpu',
      'createdAt'
    ]) {
      expect(yaml).not.toContain(excluded)
    }
  })

  it('keeps the image as stored and omits values the device does not have', () => {
    const yaml = serializeDeviceDefinition(
      {
        ...storedDevice,
        runtime: {
          ...storedDevice.runtime,
          image: 'android',
          containerArgs: 'androidboot.redroid_gpu_mode=host',
          inactivityTimeoutSeconds: 5400,
          resources: { memoryLimitMb: null, cpuLimitCpus: null }
        },
        network: { ...storedDevice.network, policy: { ...storedDevice.network.policy, allowCidrs: [] } },
        apk: { filePath: null, originalName: null, packageName: null, uploadedApkId: null }
      },
      null
    )
    expect(yaml).toBe(`apiVersion: rebroid.io/device/v1
kind: ManagedDevice
metadata:
  name: Signal
spec:
  runtime:
    image: android
  network:
    firewall: true
    allowInternet: false
    allowCidrs: []
  session:
    idleTimeout: 90m
`)
  })

  it('names the egress gateway a routed device uses, and nothing for a Direct one', () => {
    const routed = serializeDeviceDefinition(
      { ...storedDevice, egressRoute: { gatewayId: 'gw-se', gatewayName: 'Sweden VPN', state: 'tunnel-down' } },
      null
    )
    expect(routed).toContain('    allowCidrs:\n      - 10.20.0.0/16\n    egressGateway: Sweden VPN\n')
    expect(routed).not.toContain('gw-se')
    expect(routed).not.toContain('tunnel')
    expect(serializeDeviceDefinition({ ...storedDevice, egressRoute: null }, null)).not.toContain('egressGateway')
  })

  it.each([
    [0, '0s'],
    [45, '45s'],
    [120, '2m'],
    [7200, '2h'],
    [3601, '3601s']
  ])('writes %i seconds as %s', (seconds, idleTimeout) => {
    const yaml = serializeDeviceDefinition(
      { ...storedDevice, runtime: { ...storedDevice.runtime, inactivityTimeoutSeconds: seconds } },
      null
    )
    expect(yaml).toContain(`idleTimeout: ${idleTimeout}\n`)
  })
})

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
  it('keeps the form defaults for missing sections', () => {
    expect(formValues({})).toEqual({ values: defaults, notApplied: [], applied: [] })
    expect(formValues({ name: 'Only a name', runtime: {}, network: {}, session: {} })).toEqual({
      values: { ...defaults, name: 'Only a name' },
      notApplied: [],
      applied: ['name']
    })
  })

  it('names the settings the file filled, leaving out locked ones', () => {
    const definition: DeviceDefinition = {
      name: 'Signal',
      runtime: { image: 'custom/android:14', args: 'ro.foo=bar', resources: { cpus: 2 } },
      network: { allowCidrs: [], egressGateway: 'Sweden VPN' },
      session: { idleTimeoutSeconds: 60 }
    }
    expect(formValues(definition).applied).toEqual([
      'name',
      'Android image',
      'runtime arguments',
      'resource limits',
      'network access',
      'internet route',
      'idle timeout'
    ])
    const locked = { ...fullAccess, canChangeResources: false, canConfigureEgress: false, canChangeSessionLimit: false }
    expect(formValues(definition, locked).applied).toEqual(['name', 'Android image', 'runtime arguments'])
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

  it('splits ReDroid arguments into a display profile and extra arguments', () => {
    const { values } = formValues({
      runtime: {
        image: 'redroid/redroid:14.0.0-latest',
        args: 'androidboot.use_memfd=true ro.secure=0 ro.debuggable=1 androidboot.redroid_width=1600 androidboot.redroid_height=2560 androidboot.redroid_dpi=320 androidboot.redroid_fps=60 ro.foo=bar'
      }
    })
    expect(values).toMatchObject({
      containerImage: 'redroid/redroid:14.0.0-latest',
      redroidDisplayProfileId: 'tablet-16-10',
      redroidCustomDisplayWidth: defaults.redroidCustomDisplayWidth,
      redroidExtraArgs: 'ro.foo=bar',
      customContainerArgs: ''
    })
  })

  it('reads a size that matches no profile as a custom display', () => {
    const { values } = formValues({
      runtime: { args: 'androidboot.redroid_width=720 androidboot.redroid_height=1280 androidboot.redroid_dpi=240' }
    })
    expect(values).toMatchObject({
      containerImage: defaults.containerImage,
      redroidDisplayProfileId: 'custom',
      redroidCustomDisplayWidth: '720',
      redroidCustomDisplayHeight: '1280',
      redroidCustomDisplayDpi: '240',
      redroidExtraArgs: ''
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
        reason: 'Your account cannot choose the Android image.'
      },
      { setting: 'spec.runtime.args', value: 'ro.foo=bar', reason: 'Your account cannot change runtime arguments.' },
      {
        setting: 'spec.runtime.resources.memoryMb',
        value: '2048',
        reason: 'Your account cannot change resource limits.'
      },
      { setting: 'spec.runtime.resources.cpus', value: '2', reason: 'Your account cannot change resource limits.' },
      {
        setting: 'spec.network.firewall',
        value: 'false',
        reason: 'Your account cannot allow unrestricted internet access.'
      },
      {
        setting: 'spec.network.allowInternet',
        value: 'true',
        reason: 'Your account cannot allow unrestricted internet access.'
      },
      { setting: 'spec.session.idleTimeout', value: '15m', reason: 'Your account cannot change the idle timeout.' }
    ])
  })

  it('does not report file values that match the defaults', () => {
    const locked = { ...fullAccess, canChangeBaseImage: false, canUseInternet: false }
    expect(
      formValues(
        { runtime: { image: defaults.containerImage }, network: { firewall: true, allowInternet: false } },
        locked
      ).notApplied
    ).toEqual([])
  })

  it('names the reason network settings were not applied', () => {
    const network = { firewall: true, allowInternet: false, allowCidrs: ['10.0.0.0/8'] }
    const withoutFirewall = formValues({ network }, { ...fullAccess, firewallEnabled: false })
    expect(withoutFirewall.values).toEqual(defaults)
    expect(withoutFirewall.notApplied).toEqual([
      { setting: 'spec.network.allowCidrs', value: '10.0.0.0/8', reason: 'The Firewall feature is off.' }
    ])
    expect(formValues({ network }, { ...fullAccess, canConfigureEgress: false }).notApplied).toEqual([
      {
        setting: 'spec.network.allowCidrs',
        value: '10.0.0.0/8',
        reason: 'Your account cannot change network access.'
      }
    ])
  })
})

describe('egress gateway on import', () => {
  const routed = { network: { egressGateway: 'Netherlands' } }

  it('routes the new device through the gateway with that name, whatever its state', () => {
    expect(formValues(routed)).toEqual({
      values: { ...defaults, egressGatewayId: 'gw-nl' },
      notApplied: [],
      applied: ['internet route']
    })
  })

  it.each([
    [
      'no gateway has the name',
      { network: { egressGateway: 'Mars relay' } },
      fullAccess,
      'No egress gateway has this name on this server. The device starts Direct.'
    ],
    [
      'the gateways could not be read',
      routed,
      { ...fullAccess, egressGateways: null },
      'Egress gateways could not be loaded. The device starts Direct.'
    ],
    [
      'the feature is off',
      routed,
      { ...fullAccess, egressGatewaysEnabled: false },
      'The Egress gateways feature is off. The device starts Direct.'
    ],
    [
      'the account may not use gateways',
      routed,
      { ...fullAccess, canUseEgressGateways: false },
      'Your account cannot use egress gateways. The device starts Direct.'
    ],
    [
      'the account may not change network access',
      routed,
      { ...fullAccess, canConfigureEgress: false },
      'Your account cannot change network access. The device starts Direct.'
    ]
  ])('starts Direct and says so when %s', (_case, definition, access, reason) => {
    const { values, notApplied } = formValues(definition, access)
    expect(values.egressGatewayId).toBeNull()
    expect(notApplied).toEqual([
      { setting: 'spec.network.egressGateway', value: definition.network.egressGateway, reason }
    ])
  })
})

describe('device definition round trip', () => {
  it('turns an exported device back into its original configuration', () => {
    const parsed = parseDeviceDefinition(serializeDeviceDefinition(storedDevice, 'ab'.repeat(32)))
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.definition.apk).toEqual({
      package: 'org.thoughtcrime.securesms',
      sha256: 'ab'.repeat(32),
      fileName: 'Signal-7.21.apk'
    })
    expect(formValues(parsed.definition)).toEqual({
      notApplied: [],
      applied: ['name', 'Android image', 'runtime arguments', 'resource limits', 'network access', 'idle timeout'],
      values: {
        ...defaults,
        name: 'Signal',
        containerImage: 'redroid/redroid:14.0.0-latest',
        redroidDisplayProfileId: 'tablet-16-10',
        redroidExtraArgs: 'ro.foo=bar',
        memoryLimitMb: '2048',
        cpuLimitCpus: '1.5',
        inactivityTimeoutSeconds: '-1',
        networkPolicyEnabled: true,
        networkPolicyAllowInternet: false,
        networkPolicyAllowCidrs: ['10.20.0.0/16']
      }
    })
  })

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
    if (!parsed.ok) throw new Error(parsed.error)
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
