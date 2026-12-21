import { createHash } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import type { NetworkRef } from '../../libvirt/contracts/libvirt-network';
import {
  LIBVIRT_NETWORK_CONFIG,
  LIBVIRT_NETWORK_CONFIG_XML,
  NetworkXmlInvalidError,
  type LibvirtNetworkConfigPort,
  type LibvirtNetworkConfigXml,
  type NetworkDhcpLease,
  type NetworkSettings,
} from '../../libvirt/contracts/libvirt-network-config';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import {
  checkNetworkSettings,
  type NetworkSettingsError,
} from './network-settings.rules';

/** A network's stored definition as the editor sees it. */
export interface NetworkConfigView {
  /** A hash of the stored XML: changes when anything in it changes. */
  revision: string;
  name: string;
  active: boolean;
  xml: string;
  /** Null when the XML uses something the structured editor does not write. */
  settings: NetworkSettings | null;
  /** The network runs a configuration other than the stored one until it restarts. */
  restartPending: boolean;
}

export interface NetworkConfigChange {
  expectedRevision: string;
  /** Exactly one of `settings` and `xml`. */
  settings?: NetworkSettings;
  xml?: string;
}

export interface NetworkConfigResult {
  config: NetworkConfigView;
  /**
   * `applied` when the running network took the change without a restart,
   * `restart` when it keeps its configuration until it restarts, and
   * `inactive` when the network is not running.
   */
  live: 'applied' | 'restart' | 'inactive';
}

/** A field-free error for a change that is not well-formed network XML. */
const xmlError: NetworkSettingsError = { field: 'xml', code: 'invalid' };

const revisionOf = (xml: string): string =>
  createHash('sha256').update(xml).digest('hex').slice(0, 32);

/** Live XML carries runtime attributes; compare documents without them and without layout. */
const canonical = (xml: string): string =>
  xml
    .replace(/\s+connections='\d+'|\s+connections="\d+"/g, '')
    .replace(/>\s+</g, '><')
    .trim();

/**
 * Reads and changes a network's stored definition. Networks are host-level
 * objects, so every call is for the `all` scope only. Changes are serialized
 * per network and checked against the revision the caller read; a running
 * network takes what libvirt can change live (fixed leases, DHCP ranges, DNS
 * hosts, port groups) at once, and the rest at its next start.
 */
@Injectable()
export class NetworkConfigService {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(LIBVIRT_NETWORK_CONFIG)
    private readonly port: LibvirtNetworkConfigPort,
    @Inject(LIBVIRT_NETWORK_CONFIG_XML)
    private readonly codec: LibvirtNetworkConfigXml,
    private readonly model: InventoryReadModel,
  ) {}

  async read(
    caller: Caller,
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<NetworkConfigView> {
    this.model.assertAll(caller);
    return this.view(ref, signal);
  }

  async leases(
    caller: Caller,
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<NetworkDhcpLease[]> {
    this.model.assertAll(caller);
    const leases = await this.port.dhcpLeases(ref, signal);
    return leases.sort((left, right) => left.ip.localeCompare(right.ip));
  }

  /**
   * Stores the change as one redefinition, or changes nothing. 409
   * `definition_conflict` when the stored XML is not the revision the caller
   * read; 422 `definition_invalid` with `errors` for refused fields.
   */
  update(
    caller: Caller,
    ref: NetworkRef,
    change: NetworkConfigChange,
  ): Promise<NetworkConfigResult> {
    this.model.assertAll(caller);
    if ((change.settings === undefined) === (change.xml === undefined)) {
      throw this.invalid([xmlError]);
    }
    return this.serialized(ref, () => this.apply(caller, ref, change));
  }

  /**
   * Gives `mac` the fixed IPv4 address `ip` on the network's DHCP range, at
   * once when the network runs. 422 `definition_invalid` when the network
   * hands out no IPv4 addresses, or the address is outside it or taken.
   */
  reserveAddress(
    caller: Caller,
    ref: NetworkRef,
    host: { mac: string; ip: string },
  ): Promise<void> {
    this.model.assertAll(caller);
    return this.serialized(ref, async () => {
      const documents = await this.port.read(ref);
      const settings = this.settingsOf(documents.config);
      const index =
        settings?.ips.findIndex(
          (ip) => ip.family === 'ipv4' && ip.dhcp !== null,
        ) ?? -1;
      if (!settings || index < 0) {
        throw this.invalid([{ field: 'ips', code: 'not_allowed' }]);
      }
      const ips = settings.ips.map((ip, position) =>
        position === index && ip.dhcp
          ? {
              ...ip,
              dhcp: {
                ...ip.dhcp,
                hosts: [
                  ...ip.dhcp.hosts,
                  { mac: host.mac, name: null, ip: host.ip },
                ],
              },
            }
          : ip,
      );
      await this.apply(caller, ref, {
        expectedRevision: revisionOf(documents.config),
        settings: { ...settings, ips },
      });
    });
  }

  /** Drops the fixed addresses of `mac`, as a failed create leaves them. */
  releaseAddress(caller: Caller, ref: NetworkRef, mac: string): Promise<void> {
    this.model.assertAll(caller);
    return this.serialized(ref, async () => {
      const documents = await this.port.read(ref);
      const settings = this.settingsOf(documents.config);
      if (!settings) return;
      const ips = settings.ips.map((ip) =>
        ip.dhcp
          ? {
              ...ip,
              dhcp: {
                ...ip.dhcp,
                hosts: ip.dhcp.hosts.filter((entry) => entry.mac !== mac),
              },
            }
          : ip,
      );
      await this.apply(caller, ref, {
        expectedRevision: revisionOf(documents.config),
        settings: { ...settings, ips },
      });
    });
  }

  private async apply(
    caller: Caller,
    ref: NetworkRef,
    change: NetworkConfigChange,
  ): Promise<NetworkConfigResult> {
    const documents = await this.port.read(ref);
    if (revisionOf(documents.config) !== change.expectedRevision) {
      throw new ConflictException(
        errorBody(
          'definition_conflict',
          'The network’s definition changed since it was read.',
        ),
      );
    }
    const xml = this.nextXml(documents.config, ref, documents.name, change);
    await this.port.define(ref, xml);

    let live: NetworkConfigResult['live'] = 'inactive';
    if (documents.active && documents.live !== null) {
      live = 'restart';
      const running = this.settingsOf(documents.live);
      const stored = this.settingsOf((await this.port.read(ref)).config);
      const updates =
        running && stored
          ? this.codec.liveUpdatesBetween(running, stored)
          : null;
      if (updates) {
        // A refused live update leaves the stored change in place: it applies at the next start.
        await this.port
          .applyLive(ref, updates)
          .then(() => (live = 'applied'))
          .catch(() => undefined);
      }
    }
    await this.model.readNetworkFresh(caller, ref).catch(() => undefined);
    return { config: await this.view(ref), live };
  }

  private nextXml(
    stored: string,
    ref: NetworkRef,
    name: string,
    change: NetworkConfigChange,
  ): string {
    try {
      if (change.settings !== undefined) {
        if (this.codec.readSettings(stored) === null) {
          // The structured editor would drop what it cannot write.
          throw this.invalid([{ field: 'settings', code: 'not_allowed' }]);
        }
        const errors = checkNetworkSettings(change.settings);
        if (errors.length > 0) throw this.invalid(errors);
        return this.codec.applySettings(stored, change.settings);
      }
      const xml = this.codec.keepIdentity(change.xml ?? '', name, ref.uuid);
      if (xml === null)
        throw this.invalid([{ field: 'xml', code: 'not_allowed' }]);
      return xml;
    } catch (error) {
      if (error instanceof NetworkXmlInvalidError)
        throw this.invalid([xmlError]);
      throw error;
    }
  }

  private async view(
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<NetworkConfigView> {
    const documents = await this.port.read(ref, signal);
    const settings = this.settingsOf(documents.config);
    let restartPending = false;
    if (documents.active && documents.live !== null) {
      const running = this.settingsOf(documents.live);
      restartPending =
        settings && running
          ? JSON.stringify(settings) !== JSON.stringify(running)
          : canonical(documents.config) !== canonical(documents.live);
    }
    return {
      revision: revisionOf(documents.config),
      name: documents.name,
      active: documents.active,
      xml: documents.config,
      settings,
      restartPending,
    };
  }

  private settingsOf(xml: string): NetworkSettings | null {
    try {
      return this.codec.readSettings(xml);
    } catch {
      return null;
    }
  }

  private invalid(
    errors: NetworkSettingsError[],
  ): UnprocessableEntityException {
    return new UnprocessableEntityException(
      errorBody(
        'definition_invalid',
        'The network settings were refused. See `errors` for the fields.',
        { errors },
      ),
    );
  }

  private async serialized<T>(
    ref: NetworkRef,
    work: () => Promise<T>,
  ): Promise<T> {
    const key = `${ref.hostId}/${ref.uuid}`;
    const previous = this.queues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    this.queues.set(key, run);
    try {
      return await run;
    } finally {
      if (this.queues.get(key) === run) this.queues.delete(key);
    }
  }
}
