import type { ContainerSettingValues } from '@rebroid/core/contracts/docker'

const gibibyte = 1024 ** 3

/** A container of the specs that has something of everything. */
export const settingValues = (own: Partial<ContainerSettingValues> = {}): ContainerSettingValues => ({
  name: 'web',
  running: true,
  composeProject: null,
  image: { reference: 'nginx:latest', hasMoved: false, ports: ['80/tcp'], labels: [], volumes: ['/cache'] },
  env: [
    { name: 'MODE', value: 'live', imageValue: null },
    { name: 'DB_PASSWORD', value: 'old-secret', imageValue: null },
    { name: 'LANG', value: 'pl_PL.UTF-8', imageValue: 'C.UTF-8' },
    { name: 'PATH', value: '/bin', imageValue: '/bin' }
  ],
  ports: [{ containerPort: 80, protocol: 'tcp', hostIp: null, hostPort: 8080 }],
  keptPorts: [],
  publishesAllPorts: false,
  portsRefusal: null,
  mounts: [
    { type: 'volume', source: 'web-data', target: '/data', readOnly: false },
    { type: 'volume', source: null, target: '/cache', readOnly: false },
    { type: 'bind', source: '/srv/site', target: '/site', readOnly: true }
  ],
  keptMounts: [],
  mountsRefusal: null,
  limits: { memoryBytes: null, nanoCpus: null },
  restartPolicy: { name: 'unless-stopped', maximumRetries: 0 },
  host: { cpus: 8, memoryBytes: 32 * gibibyte },
  ...own
})
