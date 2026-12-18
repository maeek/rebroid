import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import { LibvirtHost } from './libvirt-host.entity';

const LOCAL_HOST_ID = 'local';
const LOCAL_HOST_NAME = 'This host';
const DEFAULT_POOL_SIZE = 3;

@Injectable()
export class LibvirtHostsRepository {
  constructor(
    @InjectRepository(LibvirtHost)
    private readonly hosts: Repository<LibvirtHost>,
  ) {}

  list() {
    return this.hosts.find({ order: { kind: 'ASC', name: 'ASC', id: 'ASC' } });
  }

  /**
   * Creates the local host record, or sets its enabled flag to match the
   * deployment config. The record stays when the config turns it off, so the
   * host keeps its id if the config turns it on again.
   */
  async syncLocalHost(enabled: boolean) {
    const existing = await this.hosts.findOneBy({ id: LOCAL_HOST_ID });
    if (!existing) {
      if (!enabled) return null;
      await this.hosts.insert({
        id: LOCAL_HOST_ID,
        kind: 'local',
        name: LOCAL_HOST_NAME,
        enabled: true,
        poolSize: DEFAULT_POOL_SIZE,
      });
    } else if (existing.enabled !== enabled) {
      await this.hosts.update({ id: LOCAL_HOST_ID }, { enabled });
    }
    return this.hosts.findOneByOrFail({ id: LOCAL_HOST_ID });
  }

  findById(id: string) {
    return this.hosts.findOneBy({ id });
  }

  /** Inserts a remote host record. The id is chosen by the caller because the sealed key is bound to it. */
  async insertRemote(record: {
    id: string;
    name: string;
    enabled: boolean;
    poolSize: number;
    address: string;
    port: number;
    username: string;
    pinnedFingerprint: string | null;
    publicKey: string;
    sealedPrivateKey: string;
  }) {
    await this.hosts.insert({ ...record, kind: 'ssh' });
  }

  async updateRemote(
    id: string,
    changes: Partial<
      Pick<
        LibvirtHost,
        | 'name'
        | 'enabled'
        | 'poolSize'
        | 'address'
        | 'port'
        | 'username'
        | 'pinnedFingerprint'
      >
    >,
  ) {
    await this.hosts.update({ id, kind: 'ssh' }, changes);
  }

  /** Pins the fingerprint unless one is already pinned. Returns the pinned value. */
  async pinFingerprintIfUnset(id: string, fingerprint: string) {
    await this.hosts.update(
      { id, kind: 'ssh', pinnedFingerprint: IsNull() },
      { pinnedFingerprint: fingerprint },
    );
    return (await this.hosts.findOneBy({ id }))?.pinnedFingerprint ?? null;
  }

  async deleteRemote(id: string) {
    await this.hosts.delete({ id, kind: 'ssh' });
  }

  async setPendingKey(id: string, publicKey: string, sealedPrivateKey: string) {
    await this.hosts.update(
      { id, kind: 'ssh' },
      {
        pendingPublicKey: publicKey,
        pendingSealedPrivateKey: sealedPrivateKey,
      },
    );
  }

  async markKeyAuthorized(id: string) {
    await this.hosts.update(
      { id, kind: 'ssh', keyAuthorized: false },
      { keyAuthorized: true },
    );
  }

  /** Makes the pending key current, if it is still the one that just connected. */
  async promotePendingKey(id: string, sealedPendingKey: string) {
    const host = await this.hosts.findOneBy({
      id,
      kind: 'ssh',
      pendingSealedPrivateKey: sealedPendingKey,
    });
    if (!host?.pendingPublicKey) return;
    await this.hosts.update(
      { id },
      {
        publicKey: host.pendingPublicKey,
        sealedPrivateKey: sealedPendingKey,
        pendingPublicKey: null,
        pendingSealedPrivateKey: null,
      },
    );
  }
}
