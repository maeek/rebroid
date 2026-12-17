import type { HostId } from '../contracts/libvirt-host';
import type { DiskDevice, MachineState } from '../contracts/libvirt-machine';
import type { NetworkForwardMode } from '../contracts/libvirt-network';
import type { StoragePoolType } from '../contracts/libvirt-storage';

/**
 * What the inventory contract suite expects a host to hold, as plain data.
 * Each binding builds its world from it: the real adapter writes it into a
 * libvirt test daemon (`daemon-seed.ts`); the in-memory fake
 * (`InMemoryLibvirt`) loads it into its own host objects. The suite then checks that reads return
 * exactly these objects, found by UUID (hosts may hold others too, such as the
 * test driver's default `test` machine).
 */
export interface SeedMachine {
  name: string;
  uuid: string;
  vcpus: number;
  memoryMiB: number;
  state: Extract<MachineState, 'running' | 'shutoff' | 'paused'>;
  autostart: boolean;
  /** False creates a transient machine (running or paused only). */
  persistent: boolean;
  disks: { target: string; bus: string; device: DiskDevice; file: string }[];
  interfaces: { mac: string; model: string; network: string }[];
  graphics: { type: 'vnc'; address: string }[];
  /** A console password; reads of the XML must never contain it. */
  graphicsPassword?: string;
}

export interface SeedNetwork {
  name: string;
  uuid: string;
  forward: Extract<NetworkForwardMode, 'nat' | 'route' | 'bridge' | 'isolated'>;
  bridge: string;
  ip?: { address: string; prefix: 24; dhcp?: { start: string; end: string } };
  active: boolean;
  autostart: boolean;
}

interface SeedVolume {
  name: string;
  capacityBytes: number;
  format: 'raw' | 'qcow2';
}

export interface SeedPool {
  name: string;
  uuid: string;
  type: Extract<StoragePoolType, 'dir' | 'netfs'>;
  path: string;
  active: boolean;
  autostart: boolean;
  /** Only an active pool can hold volumes. */
  volumes: SeedVolume[];
}

export interface SeedHost {
  id: HostId;
  machines: SeedMachine[];
  networks: SeedNetwork[];
  pools: SeedPool[];
}

const MIB = 1024 * 1024;

/** Two hosts that hold nothing in common (names, UUIDs, MAC addresses). */
export const seedHosts = (
  ids: readonly [HostId, HostId] = ['host-a', 'host-b'],
): [SeedHost, SeedHost] => [
  {
    id: ids[0],
    machines: [
      {
        name: 'a-web',
        uuid: 'a0000000-0000-4000-8000-000000000001',
        vcpus: 2,
        memoryMiB: 1024,
        state: 'running',
        autostart: true,
        persistent: true,
        disks: [
          {
            target: 'vda',
            bus: 'virtio',
            device: 'disk',
            file: '/images/a-web.qcow2',
          },
          {
            target: 'sda',
            bus: 'sata',
            device: 'cdrom',
            file: '/isos/install.iso',
          },
        ],
        interfaces: [
          { mac: '52:54:00:0a:00:01', model: 'virtio', network: 'a-nat' },
        ],
        graphics: [{ type: 'vnc', address: '127.0.0.1' }],
        graphicsPassword: 'a-web-console-secret',
      },
      {
        name: 'a-db',
        uuid: 'a0000000-0000-4000-8000-000000000002',
        vcpus: 4,
        memoryMiB: 4096,
        state: 'shutoff',
        autostart: false,
        persistent: true,
        disks: [
          {
            target: 'vda',
            bus: 'virtio',
            device: 'disk',
            file: '/images/a-db.qcow2',
          },
        ],
        interfaces: [],
        graphics: [],
      },
      {
        name: 'a-scratch',
        uuid: 'a0000000-0000-4000-8000-000000000003',
        vcpus: 1,
        memoryMiB: 512,
        state: 'paused',
        autostart: false,
        persistent: false,
        disks: [],
        interfaces: [
          { mac: '52:54:00:0a:00:03', model: 'e1000', network: 'a-nat' },
        ],
        graphics: [],
      },
    ],
    networks: [
      {
        name: 'a-nat',
        uuid: 'a1000000-0000-4000-8000-000000000001',
        forward: 'nat',
        bridge: 'virbr-a1',
        ip: {
          address: '192.168.151.1',
          prefix: 24,
          dhcp: { start: '192.168.151.10', end: '192.168.151.200' },
        },
        active: true,
        autostart: true,
      },
      {
        name: 'a-isolated',
        uuid: 'a1000000-0000-4000-8000-000000000002',
        forward: 'isolated',
        bridge: 'virbr-a2',
        ip: { address: '192.168.152.1', prefix: 24 },
        active: false,
        autostart: false,
      },
    ],
    pools: [
      {
        name: 'a-images',
        uuid: 'a2000000-0000-4000-8000-000000000001',
        type: 'dir',
        path: '/pools/a-images',
        active: true,
        autostart: true,
        volumes: [
          { name: 'a-web.qcow2', capacityBytes: 20 * MIB, format: 'qcow2' },
          { name: 'blank.img', capacityBytes: 8 * MIB, format: 'raw' },
        ],
      },
      {
        name: 'a-nas',
        uuid: 'a2000000-0000-4000-8000-000000000002',
        type: 'netfs',
        path: '/pools/a-nas',
        active: false,
        autostart: false,
        volumes: [],
      },
    ],
  },
  {
    id: ids[1],
    machines: [
      {
        name: 'b-ci',
        uuid: 'b0000000-0000-4000-8000-000000000001',
        vcpus: 8,
        memoryMiB: 8192,
        state: 'running',
        autostart: false,
        persistent: true,
        disks: [
          {
            target: 'vda',
            bus: 'virtio',
            device: 'disk',
            file: '/images/b-ci.qcow2',
          },
        ],
        interfaces: [
          { mac: '52:54:00:0b:00:01', model: 'virtio', network: 'b-routed' },
        ],
        graphics: [{ type: 'vnc', address: '127.0.0.1' }],
      },
      {
        name: 'b-archive',
        uuid: 'b0000000-0000-4000-8000-000000000002',
        vcpus: 1,
        memoryMiB: 256,
        state: 'shutoff',
        autostart: true,
        persistent: true,
        disks: [],
        interfaces: [],
        graphics: [],
      },
    ],
    networks: [
      {
        name: 'b-routed',
        uuid: 'b1000000-0000-4000-8000-000000000001',
        forward: 'route',
        bridge: 'virbr-b1',
        ip: { address: '10.77.0.1', prefix: 24 },
        active: true,
        autostart: false,
      },
      {
        name: 'b-bridge',
        uuid: 'b1000000-0000-4000-8000-000000000002',
        forward: 'bridge',
        bridge: 'br-b',
        active: true,
        autostart: true,
      },
    ],
    pools: [
      {
        name: 'b-images',
        uuid: 'b2000000-0000-4000-8000-000000000001',
        type: 'dir',
        path: '/pools/b-images',
        active: true,
        autostart: false,
        volumes: [
          { name: 'b-ci.qcow2', capacityBytes: 40 * MIB, format: 'qcow2' },
        ],
      },
    ],
  },
];
