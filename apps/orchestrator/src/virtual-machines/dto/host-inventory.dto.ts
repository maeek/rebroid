import type { Network } from '@rebroid/core/virtual-machines/networks';
import type {
  StoragePool,
  Volume,
} from '@rebroid/core/virtual-machines/storage';
import type {
  NetworkSummary,
  StoragePoolSummary,
  VolumeSummary,
} from '@rebroid/libvirt-adapter/contracts';

export const networkDto = (network: NetworkSummary): Network =>
  structuredClone(network);

export const storagePoolDto = (pool: StoragePoolSummary): StoragePool =>
  structuredClone(pool);

export const volumeDto = (volume: VolumeSummary): Volume =>
  structuredClone(volume);
