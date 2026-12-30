// `scripts/check-compose-wiring.mjs` loads this file with Node, so it imports nothing that needs the app's aliases.

type ComposePart = {
  /** What the part adds to the `rebroid` service. */
  rebroid?: {
    networks?: readonly string[]
    environment?: Readonly<Record<string, string>>
    volumes?: readonly string[]
    /** The devices it may open below its mounts, as cgroup rules. */
    deviceRules?: readonly string[]
  }
  /** The settings of the service named like the part, as YAML. */
  service?: string
  /** The networks and volumes it declares for the whole file. */
  networks?: readonly string[]
  volumes?: readonly string[]
}

/**
 * What a feature can need from the deployment, in the order a snippet lists it. `pnpm test:compose` merges every part
 * into the quick start and into `deploy/compose.yaml`, and compares its service with the one there. `rebroid` joins
 * `default`, the only network of the quick start, because the complete stack does not use it.
 */
const composeParts = {
  'docker-socket': {
    rebroid: { volumes: ['/var/run/docker.sock:/var/run/docker.sock'] }
  },
  'local-libvirt': {
    rebroid: {
      environment: { LIBVIRT_LOCAL_HOST_ENABLED: '"true"' },
      // The GPUs that encode consoles. A mount, because `devices` stops the start on a server without a GPU.
      volumes: [
        '/var/run/libvirt:/var/run/libvirt',
        '/var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro',
        '/dev/dri:/dev/dri'
      ],
      deviceRules: ['c 226:* rw']
    }
  },
  'display-sidecar': {
    rebroid: { networks: ['default'] },
    service: `
image: ghcr.io/maeek/rebroid/display-sidecar:\${REBROID_IMAGE_TAG:-latest}
container_name: rebroid-display-sidecar
restart: unless-stopped
init: true
cap_drop: [ALL]
sysctls:
  net.ipv4.ip_forward: "0"
ports:
  - "40000:40000/udp"
volumes:
  - shared-secrets:/app/secrets:ro`
  },
  'firewall-agent': {
    rebroid: {
      environment: { FIREWALL_AGENT_SOCKET: '/run/rebroid-firewall/agent.sock' },
      volumes: ['firewall-agent-secrets:/app/firewall-agent-secrets', 'firewall-agent-run:/run/rebroid-firewall']
    },
    service: `
image: ghcr.io/maeek/rebroid/app:\${REBROID_IMAGE_TAG:-latest}
command: [firewall-agent]
restart: unless-stopped
network_mode: host
cap_drop: [ALL]
cap_add: [NET_ADMIN, NET_RAW]
volumes:
  - firewall-agent-secrets:/app/secrets:ro
  - firewall-agent-run:/run/rebroid-firewall`,
    volumes: ['firewall-agent-secrets', 'firewall-agent-run']
  },
  'stream-relay': {
    rebroid: {
      environment: { STREAM_RELAY_SOCKET: '/run/rebroid-stream/relay.sock' },
      volumes: ['stream-relay-secrets:/app/stream-relay-secrets', 'stream-relay-run:/run/rebroid-stream']
    },
    service: `
image: ghcr.io/maeek/rebroid/app:\${REBROID_IMAGE_TAG:-latest}
command: [stream-relay]
restart: unless-stopped
network_mode: host
user: "10001:10001"
cap_drop: [ALL]
volumes:
  - stream-relay-secrets:/app/secrets:ro
  - stream-relay-run:/run/rebroid-stream`,
    volumes: ['stream-relay-secrets', 'stream-relay-run']
  },
  'external-adb': {
    rebroid: {
      networks: ['default', 'external-adb'],
      environment: { EXTERNAL_ADB_BROKER_URL: 'http://external-adb:8000' },
      volumes: ['external-adb-keys:/app/external-adb-keys']
    },
    service: `
image: ghcr.io/maeek/rebroid/display-sidecar:\${REBROID_IMAGE_TAG:-latest}
restart: unless-stopped
init: true
cap_drop: [ALL]
depends_on:
  rebroid:
    condition: service_healthy
environment:
  EXTERNAL_ADB_ENABLED: "true"
  DISPLAY_WEBRTC_UDP_PORT: "40002"
ports:
  - "40002:40002/udp"
volumes:
  - external-adb-keys:/app/adb-keys
  - type: volume
    source: shared-secrets
    target: /run/rebroid-external-adb
    read_only: true
    volume:
      subpath: external-adb
      nocopy: true
networks:
  external-adb:
    aliases: [external-adb.rebroid.internal]`,
    networks: ['external-adb'],
    volumes: ['external-adb-keys']
  },
  'ocr-sidecar': {
    rebroid: {
      networks: ['default'],
      environment: { OCR_SIDECAR_BASE_URL: 'http://ocr-sidecar:8100' }
    },
    service: `
image: ghcr.io/maeek/rebroid/ocr-sidecar:\${REBROID_IMAGE_TAG:-latest}
restart: unless-stopped
cap_drop: [ALL]`
  }
} as const satisfies Record<string, ComposePart>

export type ComposePartId = keyof typeof composeParts

export const composePartIds = Object.keys(composeParts) as ComposePartId[]

const indent = (text: string, spaces: number) => text.replace(/^(?=.)/gm, ' '.repeat(spaces))
const list = (items: readonly string[]) => items.map(item => `  - ${item}`)

/** A `compose.override.yaml` that adds the parts to a Compose file of Rebroid, whichever of them that has already. */
export const composeSnippet = (ids: readonly ComposePartId[]) => {
  const chosen = composePartIds
    .filter(id => ids.includes(id))
    .map(id => ({ id, part: composeParts[id] as ComposePart }))
  const collect = (read: (part: ComposePart) => readonly string[] | undefined) => [
    ...new Set(chosen.flatMap(({ part }) => read(part) ?? []))
  ]
  const networks = collect(part => part.rebroid?.networks)
  const environment = chosen.flatMap(({ part }) => Object.entries(part.rebroid?.environment ?? {}))
  const mounts = collect(part => part.rebroid?.volumes)
  const deviceRules = collect(part => part.rebroid?.deviceRules)
  const rebroid = [
    ...(networks.length ? [`networks: [${networks.join(', ')}]`] : []),
    ...(environment.length ? ['environment:', ...environment.map(([name, value]) => `  ${name}: ${value}`)] : []),
    ...(mounts.length ? ['volumes:', ...list(mounts)] : []),
    ...(deviceRules.length ? [`device_cgroup_rules: [${deviceRules.map(rule => `'${rule}'`).join(', ')}]`] : [])
  ].join('\n')
  const services = [
    ...(rebroid ? [['rebroid', rebroid]] : []),
    ...chosen.flatMap(({ id, part }) => (part.service ? [[id, part.service.trim()]] : []))
  ].map(([name, settings]) => `  ${name}:\n${indent(settings, 4)}`)
  const declared = (key: 'networks' | 'volumes') => {
    const names = collect(part => part[key])
    return names.length ? [`${key}:\n${names.map(name => `  ${name}:`).join('\n')}`] : []
  }
  return `${[`services:\n${services.join('\n\n')}`, ...declared('networks'), ...declared('volumes')].join('\n\n')}\n`
}
