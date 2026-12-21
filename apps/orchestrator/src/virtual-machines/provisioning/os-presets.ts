import type { MachineIconKey } from '@rebroid/core/machines/icons';
import type {
  BlueprintDiskBus,
  BlueprintFirmware,
  BlueprintNicModel,
  BlueprintVideo,
} from '../../libvirt/contracts/libvirt-machine-provisioning';

export const osPresetIds = [
  'ubuntu',
  'debian',
  'fedora',
  'rhel',
  'arch',
  'opensuse',
  'linux',
  'windows-11',
  'windows-10',
  'windows-server',
  'freebsd',
  'other',
] as const;

export type OsPresetId = (typeof osPresetIds)[number];

export const isOsPresetId = (value: unknown): value is OsPresetId =>
  typeof value === 'string' &&
  (osPresetIds as readonly string[]).includes(value);

/** The hardware an OS runs well on, which a new machine starts from. */
interface OsPresetHardware {
  vcpus: number;
  memoryMib: number;
  diskGib: number;
  firmware: BlueprintFirmware;
  tpm: boolean;
  diskBus: BlueprintDiskBus;
  nicModel: BlueprintNicModel;
  video: BlueprintVideo;
  clock: 'utc' | 'localtime';
  hyperv: boolean;
  guestAgent: boolean;
  sound: boolean;
}

export interface OsPreset {
  id: OsPresetId;
  /** libosinfo's id, which tools and Rebroid's icons read from the domain's metadata. */
  osId: string | null;
  icon: MachineIconKey | null;
  family: 'linux' | 'windows' | 'bsd' | 'other';
  defaults: OsPresetHardware;
  /** Below these the installer usually refuses to run. */
  minimum: { memoryMib: number; diskGib: number };
}

const linux: OsPresetHardware = {
  vcpus: 2,
  memoryMib: 4096,
  diskGib: 25,
  firmware: 'uefi',
  tpm: false,
  diskBus: 'virtio',
  nicModel: 'virtio',
  video: 'virtio',
  clock: 'utc',
  hyperv: false,
  guestAgent: true,
  sound: false,
};

/** Windows installs without extra drivers on SATA and e1000e; virtio needs the virtio-win drivers. */
const windows: OsPresetHardware = {
  vcpus: 4,
  memoryMib: 8192,
  diskGib: 80,
  firmware: 'uefi-secure',
  tpm: true,
  diskBus: 'sata',
  nicModel: 'e1000e',
  video: 'vga',
  clock: 'localtime',
  hyperv: true,
  guestAgent: true,
  sound: true,
};

const linuxPreset = (
  id: OsPresetId,
  osId: string,
  icon: MachineIconKey,
): OsPreset => ({
  id,
  osId,
  icon,
  family: 'linux',
  defaults: linux,
  minimum: { memoryMib: 1024, diskGib: 10 },
});

export const osPresets: Readonly<Record<OsPresetId, OsPreset>> = {
  ubuntu: linuxPreset('ubuntu', 'http://ubuntu.com/ubuntu/24.04', 'ubuntu'),
  debian: linuxPreset('debian', 'http://debian.org/debian/12', 'debian'),
  fedora: linuxPreset(
    'fedora',
    'http://fedoraproject.org/fedora/unknown',
    'fedora',
  ),
  rhel: linuxPreset('rhel', 'http://redhat.com/rhel/9.4', 'redhat'),
  arch: linuxPreset('arch', 'http://archlinux.org/archlinux/rolling', 'arch'),
  opensuse: linuxPreset(
    'opensuse',
    'http://opensuse.org/opensuse/tumbleweed',
    'opensuse',
  ),
  linux: linuxPreset('linux', 'http://libosinfo.org/linux/2022', 'linux'),
  'windows-11': {
    id: 'windows-11',
    osId: 'http://microsoft.com/win/11',
    icon: 'windows',
    family: 'windows',
    defaults: windows,
    minimum: { memoryMib: 4096, diskGib: 64 },
  },
  'windows-10': {
    id: 'windows-10',
    osId: 'http://microsoft.com/win/10',
    icon: 'windows',
    family: 'windows',
    defaults: { ...windows, firmware: 'uefi', tpm: false, diskGib: 64 },
    minimum: { memoryMib: 2048, diskGib: 32 },
  },
  'windows-server': {
    id: 'windows-server',
    osId: 'http://microsoft.com/win/2k22',
    icon: 'windows',
    family: 'windows',
    defaults: { ...windows, sound: false },
    minimum: { memoryMib: 2048, diskGib: 32 },
  },
  freebsd: {
    id: 'freebsd',
    osId: 'http://freebsd.org/freebsd/14.0',
    icon: 'freebsd',
    family: 'bsd',
    defaults: { ...linux, firmware: 'bios', video: 'vga', diskGib: 20 },
    minimum: { memoryMib: 1024, diskGib: 8 },
  },
  other: {
    id: 'other',
    osId: null,
    icon: null,
    family: 'other',
    defaults: {
      ...linux,
      firmware: 'bios',
      diskBus: 'sata',
      nicModel: 'e1000e',
      video: 'vga',
      guestAgent: false,
      diskGib: 20,
      memoryMib: 2048,
    },
    minimum: { memoryMib: 256, diskGib: 1 },
  },
};
