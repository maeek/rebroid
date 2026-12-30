import type { DiskSource, MachineDetail } from '../contracts/libvirt-machine';
import type { MachineDefinition } from '../contracts/libvirt-machine-definition';
import type { MachineSnapshot } from '../contracts/libvirt-machine-snapshots';
import type {
  BlockJob,
  MachineCheckpoint,
} from '../contracts/libvirt-machine-storage';
import type { NetworkSummary } from '../contracts/libvirt-network';
import type { VolumeUploadSpec } from '../contracts/libvirt-storage-pool-lifecycle.port';
import type { StoragePoolSummary } from '../contracts/libvirt-storage';
import type { OpenedGuest, OpenedVnc } from '../contracts/libvirt-console.port';
import type { LibvirtPorts } from '../libvirt-host';

type BeforeSignal<Parameters extends unknown[]> =
  Required<Parameters> extends [...infer Args, AbortSignal]
    ? Partial<Args>
    : never;

type Sample<Method> = Method extends (
  ...parameters: infer Parameters
) => Promise<infer Result>
  ? {
      args: BeforeSignal<Parameters>;
      /** Not for a method that opens a stream. */
      result: [Result] extends [OpenedVnc | OpenedGuest] ? null : Result;
    }
  : never;

export type OperationSamples = {
  [Port in keyof LibvirtPorts]: {
    [Method in keyof LibvirtPorts[Port]]: Sample<LibvirtPorts[Port][Method]>;
  };
};

const hostId = 'h1';
const uuid = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const ref = { hostId, uuid };
const file: DiskSource = { kind: 'file', path: '/images/lab.qcow2' };
const nothing = undefined;

const machine: MachineDetail = {
  hostId,
  uuid,
  name: 'lab',
  state: 'running',
  stateReason: 'booted',
  vcpus: 2,
  memoryBytes: 2 ** 31,
  firmware: { type: 'uefi', secureBoot: true },
  osId: null,
  autostart: false,
  persistent: true,
  restartNeeded: true,
  warning: { code: 'xml-unreadable', message: 'The XML could not be read.' },
  disks: [
    { target: 'vda', bus: 'virtio', device: 'disk', source: file },
    { target: 'sda', bus: null, device: 'cdrom', source: null },
    {
      target: 'vdb',
      bus: 'virtio',
      device: 'disk',
      source: { kind: 'network', protocol: 'rbd', name: null },
    },
  ],
  interfaces: [
    {
      mac: '52:54:00:00:00:01',
      model: 'virtio',
      attachment: { kind: 'network', network: 'default' },
    },
  ],
  graphics: [{ type: 'vnc', listen: { kind: 'socket', path: null } }],
};

const network: NetworkSummary = {
  hostId,
  uuid,
  name: 'default',
  state: 'active',
  autostart: true,
  forward: 'nat',
  bridge: 'virbr0',
  ipRanges: [
    {
      family: 'ipv4',
      address: '192.168.122.1',
      prefix: 24,
      dhcpRanges: [{ start: '192.168.122.2', end: '192.168.122.254' }],
    },
  ],
};

const pool: StoragePoolSummary = {
  hostId,
  uuid,
  name: 'default',
  state: 'running',
  autostart: true,
  capacityBytes: 100,
  allocationBytes: 40,
  availableBytes: 60,
  type: 'dir',
  path: '/images',
};

const definition: MachineDefinition = {
  tuning: { hugepages: 'no' },
  revision: 'r1',
  vcpus: 2,
  memoryMiB: 2048,
  devices: [
    {
      id: 'disk:vda',
      kind: 'disk',
      summary: 'vda',
      fields: { bus: 'virtio', readonly: false, index: 1, serial: null },
      xml: '<disk/>',
    },
  ],
  persistent: true,
  running: true,
};

const snapshot: MachineSnapshot = {
  name: 'before',
  description: null,
  createdAtMs: 1_700_000_000_000,
  state: 'running',
  parent: null,
  current: true,
  memory: 'internal',
  disks: [{ target: 'vda', location: 'internal' }],
};

const job: BlockJob = {
  kind: 'copy',
  current: 1,
  end: 2,
  bandwidthMiBs: 0,
  ready: false,
};

const checkpoint: MachineCheckpoint = {
  name: 'c1',
  description: 'first',
  createdAtMs: 1_700_000_000_000,
  parent: null,
  disks: [{ target: 'vda', bitmap: 'c1' }],
};

const upload: VolumeUploadSpec = { name: 'disk.img', sizeBytes: 4 };
const outcome = { status: 'applied', definition, appliesAt: 'next-start' };

/** Arguments and an answer of every port method, with every property a type has. */
export const operationSamples: OperationSamples = {
  inventory: {
    readHostSnapshot: {
      args: [hostId],
      result: { machines: [machine], networks: [network], pools: [pool] },
    },
    readHostResources: {
      args: [hostId],
      result: {
        collectedAtMs: 1_700_000_000_000,
        cpuCount: 8,
        cpu: { userNs: 1, kernelNs: 2, idleNs: 3, iowaitNs: 4 },
        memory: { totalKib: 4, freeKib: 3, buffersKib: 2, cachedKib: 1 },
      },
    },
    getMachine: { args: [ref], result: machine },
    getMachineXml: { args: [ref], result: '<domain/>' },
    getMachineStats: {
      args: [ref],
      result: {
        sampledAtMs: 1_700_000_000_000,
        cpuTimeNs: 1,
        vcpus: 2,
        memory: {
          currentBytes: 1,
          maximumBytes: 2,
          availableBytes: null,
          usedBytes: null,
          residentBytes: 5,
        },
        disks: [
          {
            target: 'vda',
            readBytes: 1,
            writeBytes: 2,
            readRequests: 3,
            writeRequests: null,
          },
        ],
        interfaces: [
          {
            target: 'vnet0',
            receivedBytes: 1,
            sentBytes: 2,
            receivedPackets: 3,
            sentPackets: null,
          },
        ],
      },
    },
    listNetworks: { args: [hostId], result: [network] },
    getNetworkXml: { args: [ref], result: '<network/>' },
    getStoragePoolXml: { args: [ref], result: '<pool/>' },
    listStoragePools: { args: [hostId], result: [pool] },
    listVolumes: {
      args: [hostId, uuid],
      result: [
        {
          hostId,
          poolUuid: uuid,
          name: 'lab.qcow2',
          format: 'qcow2',
          capacityBytes: 100,
          allocationBytes: null,
        },
      ],
    },
  },
  console: {
    getConsoleInfo: {
      args: [ref],
      result: {
        ref,
        runId: 7,
        vnc: {
          state: 'ready',
          socket: { path: '/run/vnc.sock' },
          passwordSet: true,
        },
        pointer: 'tablet',
        clipboard: {
          state: 'unavailable',
          reason: 'no-channel',
          afterRestart: true,
        },
      },
    },
    getRun: { args: [ref], result: { runId: null, state: 'shutoff' } },
    screenshot: {
      args: [ref],
      result: { pngBase64: 'iVBORw0KGgo=', width: 640, height: 400 },
    },
    setUpConsole: { args: [ref], result: { appliesAt: 'next-start' } },
    takeClipboard: { args: [ref], result: { appliesAt: 'next-start' } },
    openVnc: { args: [ref, 7], result: null },
    openRdp: { args: [ref, 7, '192.0.2.10'], result: null },
    openGuest: { args: [ref, 7, 5900], result: null },
  },
  machineLifecycle: {
    start: { args: [ref], result: nothing },
    shutdown: { args: [ref], result: nothing },
    forceOff: { args: [ref], result: nothing },
    reboot: { args: [ref], result: nothing },
    reset: { args: [ref], result: nothing },
    pause: { args: [ref], result: nothing },
    resume: { args: [ref], result: nothing },
    setAutostart: { args: [ref, true], result: nothing },
  },
  machineDefinition: {
    hostDevices: {
      args: [ref],
      result: [{ name: 'pci_1', type: 'pci', source: '0000:01:00.0' }],
    },
    read: { args: [ref], result: definition },
    preview: {
      args: [ref, { expectedRevision: 'r1', devices: [] }],
      result: { xml: '<domain/>', definition },
    },
    apply: {
      args: [
        ref,
        {
          tuning: { hugepages: 'yes' },
          expectedRevision: 'r1',
          domainXml: '<domain/>',
          resources: { vcpus: 4, memoryMiB: 4096 },
          devices: [
            {
              op: 'add',
              clientId: 'new-1',
              kind: 'disk',
              fields: { bus: 'virtio' },
              xml: '<disk/>',
            },
            { op: 'update', id: 'disk:vda', fields: { serial: null } },
            { op: 'remove', id: 'sound:0' },
          ],
        },
      ],
      result: {
        status: 'invalid',
        errors: [{ deviceId: null, field: 'bus', code: 'invalid' }],
      },
    },
    discardDifferences: {
      args: [ref],
      result: {
        revision: 'r1',
        differences: [
          {
            scope: 'device',
            id: 'disk:vdb',
            kind: 'disk',
            change: 'removed',
            fields: [],
            beyondFields: false,
          },
          { scope: 'setting', name: 'cputune' },
        ],
      },
    },
    discardPending: {
      args: [ref, 'r1'],
      result: outcome as {
        status: 'applied';
        definition: MachineDefinition;
        appliesAt: 'next-start';
      },
    },
  },
  machineInsights: {
    pendingChanges: {
      args: [ref],
      result: {
        running: true,
        changes: [
          {
            scope: 'device',
            id: 'disk:vda',
            kind: 'disk',
            summary: 'vda',
            change: 'changed',
            fields: [{ name: 'bus', running: 'virtio', next: null }],
          },
          {
            scope: 'setting',
            id: 'memory',
            area: 'memory',
            change: 'changed',
            fields: [{ name: 'size', running: null, next: '4096' }],
          },
        ],
        xml: { running: '<domain/>', next: '<domain id="1"/>' },
      },
    },
    compatibility: {
      args: [ref],
      result: {
        target: {
          emulator: '/usr/bin/qemu',
          arch: 'x86_64',
          machine: 'q35',
          virtType: null,
        },
        maxVcpus: 255,
        cpuModes: [{ name: 'custom', supported: true, model: 'EPYC' }],
        firmware: ['efi'],
        secureBoot: null,
        features: [{ name: 'tpm', status: 'supported' }],
        options: { diskBuses: ['virtio'] },
        checks: [
          {
            subject: 'disk:vda',
            path: 'bus',
            value: 'virtio',
            status: 'unknown',
          },
        ],
      },
    },
    health: {
      args: [ref],
      result: {
        running: true,
        disks: [
          {
            target: 'vda',
            device: 'disk',
            capacityBytes: 3,
            allocationBytes: 2,
            physicalBytes: null,
            error: 'no-space',
          },
        ],
        memory: {
          actualBytes: 1,
          availableBytes: 2,
          unusedBytes: 3,
          usableBytes: 4,
          diskCachesBytes: 5,
          swapInBytes: 6,
          swapOutBytes: 7,
          majorFaults: 8,
          residentBytes: 9,
          updatedAtMs: 1_700_000_000_000,
        },
        messages: [{ kind: 'tainting', text: 'custom arguments' }],
        pendingChanges: 1,
      },
    },
    guest: {
      args: [ref],
      result: {
        running: true,
        agent: 'connected',
        hostname: 'lab',
        os: {
          id: 'fedora',
          name: 'Fedora',
          version: null,
          kernel: null,
          machine: null,
        },
        timezone: 'UTC',
        filesystems: [
          {
            mountpoint: '/',
            name: 'vda1',
            type: 'xfs',
            totalBytes: 2,
            usedBytes: 1,
            disks: ['vda'],
          },
        ],
        addresses: [
          {
            source: 'agent',
            status: 'ok',
            interfaces: [
              {
                name: 'eth0',
                mac: null,
                addresses: [{ address: '::1', prefix: 128, family: 'ipv6' }],
              },
            ],
          },
        ],
        readAtMs: 1_700_000_000_000,
      },
    },
  },
  machineProvisioning: {
    capabilities: {
      args: [hostId],
      result: {
        arch: 'x86_64',
        machineType: 'q35',
        virtType: 'kvm',
        cpuCount: 8,
        memoryMib: 16_384,
        maxVcpus: null,
        firmware: { uefi: true, secureBoot: false },
        tpm: true,
        diskBuses: ['virtio'],
        videoModels: ['qxl'],
        cpuModes: ['host-model'],
        sound: true,
      },
    },
    domainXml: {
      args: [
        hostId,
        {
          name: 'lab',
          uuid,
          osId: null,
          vcpus: 2,
          memoryMib: 2048,
          firmware: 'uefi',
          tpm: true,
          cpuMode: 'host-passthrough',
          clock: 'utc',
          hyperv: false,
          diskBus: 'virtio',
          disks: [
            {
              kind: 'new',
              poolUuid: uuid,
              volume: 'data.raw',
              sizeBytes: 100,
              format: 'raw',
            },
            {
              kind: 'clone',
              poolUuid: uuid,
              volume: 'lab.qcow2',
              from: { poolUuid: uuid, volume: 'base.qcow2' },
              mode: 'linked',
              sizeBytes: null,
            },
            { kind: 'existing', poolUuid: uuid, volume: 'old.qcow2' },
          ],
          cdrom: { poolUuid: uuid, volume: 'setup.iso' },
          network: { kind: 'bridge', name: 'br0', mac: null },
          nicModel: 'virtio',
          video: 'virtio',
          sound: false,
          guestAgent: true,
        },
      ],
      result: '<domain/>',
    },
    create: {
      args: [
        hostId,
        {
          name: 'lab',
          uuid,
          osId: 'http://fedoraproject.org/fedora/40',
          vcpus: 2,
          memoryMib: 2048,
          firmware: 'bios',
          tpm: false,
          cpuMode: 'host-model',
          clock: 'localtime',
          hyperv: true,
          diskBus: 'sata',
          disks: [],
          cdrom: null,
          network: null,
          nicModel: 'e1000e',
          video: 'vga',
          sound: true,
          guestAgent: false,
        },
        '<domain/>',
      ],
      result: { uuid },
    },
    planImport: {
      args: [hostId, { xml: '<domain/>', name: 'lab', uuid, replaceMacs: [] }],
      result: {
        xml: '<domain/>',
        arch: 'x86_64',
        machineType: null,
        osId: null,
        vcpus: 2,
        memoryBytes: null,
        firmware: { type: 'uefi', secureBoot: true },
        tpm: true,
        disks: [
          {
            target: 'vda',
            device: 'disk',
            source: '/images/lab.qcow2',
            presence: 'found',
            volume: {
              pool: 'images',
              name: 'lab.qcow2',
              path: '/images/lab.qcow2',
            },
          },
          {
            target: 'sda',
            device: 'cdrom',
            source: null,
            presence: 'found',
            volume: null,
          },
        ],
        interfaces: [
          {
            mac: null,
            model: 'virtio',
            attachment: { kind: 'network', network: 'default' },
            presence: 'missing',
          },
        ],
        reach: [
          {
            kind: 'host_device',
            part: 'devices/hostdev',
            value: 'pci 0000:01:00.0',
            device: { presence: 'found', name: 'NVIDIA' },
          },
          {
            kind: 'script',
            part: 'devices/interface',
            value: null,
            device: null,
          },
        ],
        changes: [{ code: 'video', from: 'qxl', to: 'virtio' }],
        warnings: [{ code: 'vcpus', value: '64', limit: null }],
      },
    },
    importMachine: {
      args: [
        hostId,
        {
          xml: '<domain/>',
          name: 'lab',
          uuid,
          replaceMacs: ['52:54:00:00:00:01'],
        },
      ],
      result: { uuid },
    },
    removalDisks: {
      args: [ref],
      result: [
        {
          target: 'vda',
          device: 'disk',
          volume: {
            poolUuid: uuid,
            poolName: 'default',
            name: 'lab.qcow2',
            capacityBytes: 100,
            path: '/images/lab.qcow2',
          },
          source: '/images/lab.qcow2',
        },
      ],
    },
    remove: {
      args: [
        ref,
        { volumes: [{ poolUuid: uuid, volume: 'lab.qcow2' }], forceOff: true },
      ],
      result: {
        deleted: [{ poolUuid: uuid, volume: 'lab.qcow2' }],
        failed: [{ poolUuid: uuid, volume: 'b.qcow2', reason: 'In use.' }],
      },
    },
  },
  machineSnapshots: {
    list: { args: [ref], result: [snapshot] },
    create: {
      args: [ref, { name: 'before', description: 'the update' }],
      result: snapshot,
    },
    definitionChanges: {
      args: [ref, 'before'],
      result: [
        {
          scope: 'device',
          id: 'disk:vda',
          kind: 'disk',
          change: 'changed',
          fields: ['bus'],
          beyondFields: false,
        },
        { scope: 'setting', name: 'vcpus' },
      ],
    },
    revert: { args: [ref, 'before'], result: nothing },
    delete: { args: [ref, 'before'], result: nothing },
  },
  machineStorage: {
    listDisks: {
      args: [ref],
      result: [
        {
          target: 'vda',
          device: 'disk',
          bus: 'virtio',
          source: file,
          format: 'qcow2',
          readonly: false,
          capacityBytes: 3,
          allocationBytes: 2,
          physicalBytes: null,
          backingChain: [{ index: 1, source: file, format: 'qcow2' }],
          job,
        },
      ],
    },
    resizeDisk: { args: [ref, 'vda', 2 ** 31], result: nothing },
    setMedia: {
      args: [
        ref,
        {
          target: 'sda',
          volume: { poolUuid: uuid, volume: 'virtio-win.iso' },
        },
      ],
      result: { appliesAt: 'now' },
    },
    startBlockJob: {
      args: [
        ref,
        'vda',
        {
          kind: 'copy',
          destination: { type: 'file', path: '/new.qcow2', format: 'qcow2' },
          shallow: false,
          reuseExternal: false,
          bandwidthMiBs: 10,
        },
      ],
      result: job,
    },
    abortBlockJob: { args: [ref, 'vda', true], result: nothing },
    setBlockJobSpeed: { args: [ref, 'vda', 10], result: nothing },
    jobStats: {
      args: [ref, { completed: true }],
      result: {
        type: 'completed',
        operation: 'backup',
        timeElapsedMs: 1,
        timeRemainingMs: null,
        dataTotalBytes: 2,
        dataProcessedBytes: 3,
        dataRemainingBytes: 4,
        memoryTotalBytes: null,
        memoryProcessedBytes: null,
        memoryRemainingBytes: null,
        diskTotalBytes: 5,
        diskProcessedBytes: 6,
        diskRemainingBytes: 7,
      },
    },
    abortJob: { args: [ref], result: nothing },
    listCheckpoints: { args: [ref], result: [checkpoint] },
    createCheckpoint: {
      args: [
        ref,
        {
          name: 'c1',
          description: 'first',
          disks: [{ target: 'vda', include: true }],
          quiesce: true,
        },
      ],
      result: checkpoint,
    },
    deleteCheckpoint: {
      args: [ref, 'c1', { children: 'children-only' }],
      result: nothing,
    },
    beginBackup: {
      args: [
        ref,
        {
          disks: [{ target: 'vda', include: true }],
          destinationDir: '/backups',
          incrementalFrom: 'c1',
          checkpointName: 'c2',
          format: 'qcow2',
        },
      ],
      result: nothing,
    },
    backup: {
      args: [ref],
      result: {
        mode: 'push',
        incremental: 'c1',
        disks: [
          {
            target: 'vda',
            included: true,
            destination: '/backups/vda',
            format: null,
          },
        ],
      },
    },
    freezeFilesystems: { args: [ref, ['/']], result: 1 },
    thawFilesystems: { args: [ref], result: 1 },
  },
  machineTuning: {
    readTuning: {
      args: [ref],
      result: {
        running: true,
        persistent: true,
        host: {
          cpuCount: 8,
          onlineCpus: [0, 1],
          numaCells: [{ cell: 0, freeBytes: 1 }],
          hugePages: [{ sizeKib: 2048, freePages: 0 }],
        },
        vcpus: { live: { current: 2, maximum: 4 }, config: null },
        vcpuPins: { live: [{ vcpu: 0, cpus: [0, 1] }], config: null },
        vcpuPlacement: [{ vcpu: 0, state: 'running', cpu: 1, cpuTimeNs: 5 }],
        emulatorPin: { live: [0], config: null },
        iothreads: { live: [{ id: 1, cpus: [0] }], config: [] },
        scheduler: {
          type: 'posix',
          parameters: { live: { cpuShares: 1024 }, config: {} },
        },
        memoryLimits: {
          live: { hardLimitKib: null, softLimitKib: 10 },
          config: {},
        },
        balloon: { live: { currentKib: 1, maximumKib: 2 }, config: null },
        memoryStatsPeriod: { live: 5, config: null },
        numa: { live: { mode: 'strict', nodeset: [0] }, config: null },
        interfaces: [
          {
            mac: '52:54:00:00:00:01',
            target: 'vnet0',
            bandwidth: {
              live: {
                inbound: { average: 1, peak: 2, burst: 3, floor: 4 },
                outbound: null,
              },
              config: null,
            },
          },
        ],
        disks: [
          {
            target: 'vda',
            device: 'disk',
            ioTune: {
              live: { limits: { totalIopsSec: 100 }, groupName: null },
              config: null,
            },
          },
        ],
        lifecycle: {
          live: null,
          config: {
            onPoweroff: 'destroy',
            onReboot: 'restart',
            onCrash: null,
            onLockfailure: 'pause',
          },
        },
      },
    },
    setVcpus: { args: [ref, 4, 'both'], result: nothing },
    pinVcpu: { args: [ref, 0, [0, 1], 'live'], result: nothing },
    pinEmulator: { args: [ref, [0], 'config'], result: nothing },
    pinIothread: { args: [ref, 1, [0], 'live'], result: nothing },
    addIothread: { args: [ref, 1, 'live'], result: nothing },
    removeIothread: { args: [ref, 1, 'live'], result: nothing },
    setMemory: { args: [ref, 1024, 'both'], result: nothing },
    setMemoryStatsPeriod: { args: [ref, 5, 'both'], result: nothing },
    setSchedulerParameters: {
      args: [ref, { cpuShares: 512, vcpuQuota: -1 }, 'live'],
      result: nothing,
    },
    setMemoryLimits: {
      args: [ref, { hardLimitKib: null, softLimitKib: 10 }, 'live'],
      result: nothing,
    },
    setNumaTuning: {
      args: [ref, { mode: 'preferred', nodeset: [0] }, 'config'],
      result: nothing,
    },
    setInterfaceBandwidth: {
      args: [
        ref,
        '52:54:00:00:00:01',
        {
          inbound: { average: 1, peak: 2, burst: 3, floor: 4 },
          outbound: null,
        },
        'live',
      ],
      result: nothing,
    },
    setBlockIoTune: {
      args: [
        ref,
        'vda',
        { limits: { readBytesSec: 1 }, groupName: 'shared' },
        'live',
      ],
      result: nothing,
    },
    setLifecycleAction: {
      args: [ref, 'crash', 'coredump-restart', 'config'],
      result: nothing,
    },
  },
  networkConfig: {
    read: {
      args: [ref],
      result: {
        name: 'default',
        active: true,
        config: '<network/>',
        live: null,
      },
    },
    define: { args: [ref, '<network/>'], result: nothing },
    applyLive: {
      args: [
        ref,
        [
          {
            command: 'add',
            section: 'dhcp-host',
            parentIndex: -1,
            xml: '<host/>',
          },
        ],
      ],
      result: nothing,
    },
    dhcpLeases: {
      args: [ref],
      result: [
        {
          interfaceName: 'virbr0',
          family: 'ipv4',
          ip: '192.168.122.10',
          prefix: 24,
          mac: '52:54:00:00:00:01',
          hostname: 'lab',
          clientId: null,
          expiresAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
  },
  networkLifecycle: {
    start: { args: [ref], result: nothing },
    stop: { args: [ref], result: nothing },
    setAutostart: { args: [ref, false], result: nothing },
    define: {
      args: [
        hostId,
        {
          name: 'lab',
          forward: 'nat',
          bridge: 'virbr1',
          ipv4: {
            address: '10.0.0.1',
            prefix: 24,
            dhcp: { start: '10.0.0.2', end: '10.0.0.9' },
          },
        },
      ],
      result: uuid,
    },
    remove: { args: [ref], result: nothing },
  },
  storagePools: {
    create: {
      args: [
        hostId,
        {
          name: 'images',
          type: 'dir',
          path: '/images',
          autostart: true,
          start: true,
        },
      ],
      result: { uuid },
    },
    activate: { args: [ref], result: nothing },
    deactivate: { args: [ref], result: nothing },
    setAutostart: { args: [ref, true], result: nothing },
    remove: { args: [ref], result: nothing },
    deleteVolume: { args: [{ ...ref, name: 'old.iso' }], result: nothing },
    createVolume: { args: [ref, upload], result: nothing },
    uploadVolume: { args: [ref, upload] as never, result: nothing },
  },
};
