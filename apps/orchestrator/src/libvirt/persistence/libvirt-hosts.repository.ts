import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { nextHostColor } from '@rebroid/core/machines/colors';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import { LibvirtHost } from './libvirt-host.entity';

const LOCAL_HOST_ID = 'local';
const LOCAL_HOST_NAME = 'This host';

/** What an administrator gives for an SSH host, and the first key made for it. */
type NewSshHost = Pick<LibvirtHost, 'id' | 'name' | 'pinnedFingerprint'> & {
  address: string;
  port: number;
  username: string;
  publicKey: string;
  sealedPrivateKey: string;
};

@Injectable()
export class LibvirtHostsRepository {
  constructor(
    @InjectRepository(LibvirtHost)
    private readonly hosts: Repository<LibvirtHost>,
  ) {}

  list() {
    return this.hosts.find();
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
        color: await this.freeColor(),
        enabled: true,
      });
    } else if (existing.enabled !== enabled) {
      await this.hosts.update({ id: LOCAL_HOST_ID }, { enabled });
    }
    return this.hosts.findOneByOrFail({ id: LOCAL_HOST_ID });
  }

  findById(id: string) {
    return this.hosts.findOneBy({ id });
  }

  /** Adds an agent host and returns its id. */
  async createAgentHost(name: string, virtualMachines = true): Promise<string> {
    const id = randomUUID();
    await this.hosts.insert({
      id,
      kind: 'agent',
      name,
      virtualMachines,
      color: await this.freeColor(),
      enabled: true,
    });
    return id;
  }

  /** Adds an SSH host. The id is chosen by the caller because the sealed key is bound to it. */
  async createSshHost(host: NewSshHost) {
    await this.hosts.insert({
      ...host,
      kind: 'ssh',
      color: await this.freeColor(),
      enabled: true,
    });
  }

  async update(
    id: string,
    changes: Partial<
      Pick<
        LibvirtHost,
        | 'name'
        | 'color'
        | 'enabled'
        | 'virtualMachines'
        | 'docker'
        | 'remoteDesktops'
      >
    >,
  ) {
    await this.hosts.update({ id }, changes);
  }

  // ---- SSH hosts: every change ends when the host turns into an agent host ----

  async updateSshHost(
    id: string,
    changes: Partial<
      Pick<
        LibvirtHost,
        | 'name'
        | 'color'
        | 'enabled'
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
    const pending = {
      id,
      kind: 'ssh' as const,
      pendingSealedPrivateKey: sealedPendingKey,
    };
    const host = await this.hosts.findOneBy(pending);
    if (!host?.pendingPublicKey) return;
    await this.hosts.update(pending, {
      publicKey: host.pendingPublicKey,
      sealedPrivateKey: sealedPendingKey,
      pendingPublicKey: null,
      pendingSealedPrivateKey: null,
    });
  }

  async remove(id: string) {
    await this.hosts.delete({ id });
  }

  private async freeColor() {
    const hosts = await this.hosts.find({ select: { id: true, color: true } });
    return nextHostColor(hosts.map(({ color }) => color));
  }
}
