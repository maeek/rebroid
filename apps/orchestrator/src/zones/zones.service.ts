import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { administratorsGroupId } from '@rebroid/core/access/account-groups';
import {
  defaultZoneId,
  type ZoneMemberKind,
  zoneLimits,
} from '@rebroid/core/contracts/zone-values';
import type {
  CreateZone,
  UpdateZone,
  Zone,
} from '@rebroid/core/contracts/zones';
import type { Repository } from 'typeorm';
import { errorBody } from '../common/errors/error-body';
import { KeyedSerialQueue } from '../common/keyed-serial-queue';
import { AGENTS_FEATURE } from '../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import type { ZoneMember, ZonesPort } from './contracts/zones.port';
import { ZoneRow } from './persistence/zone.entity';

/** The list of a zone that has its members of each kind. */
const listOf = {
  hosts: 'hostIds',
  users: 'userIds',
  groups: 'groupIds',
} as const satisfies Record<ZoneMemberKind, keyof Zone>;

const unique = (ids: readonly string[]) => [...new Set(ids)];

const byName = (one: Zone, other: Zone) =>
  Number(other.id === defaultZoneId) - Number(one.id === defaultZoneId) ||
  one.name.localeCompare(other.name);

/** The groups of an account are enough to know an administrator, as in a workflow that runs for one. */
const isAdministrator = ({ scope, groupIds }: ZoneMember) =>
  scope === 'all' || Boolean(groupIds?.includes(administratorsGroupId));

/** Kept in memory, because every list of templates asks, and only this process changes them. */
@Injectable()
export class ZonesService implements ZonesPort, OnModuleInit {
  private zones: readonly Zone[] = [];
  private readonly changes = new KeyedSerialQueue<'zones'>();

  constructor(
    @InjectRepository(ZoneRow) private readonly rows: Repository<ZoneRow>,
    @Inject(FeatureFlagsService)
    private readonly features: Pick<FeatureFlagsService, 'isEnabled'>,
  ) {}

  async onModuleInit() {
    this.zones = await this.rows.find();
  }

  list(): Zone[] {
    return [...this.zones].sort(byName);
  }

  // ---- who may use what ----

  mayUse(member: ZoneMember, hostId: string): boolean {
    const hosts = this.usableHosts(member);
    return hosts === 'all' || hosts.includes(hostId);
  }

  assertMayUse(member: ZoneMember, hostId: string): void {
    if (this.mayUse(member, hostId)) return;
    throw new ForbiddenException(
      errorBody(
        'agent_not_allowed',
        'This account may not run machines on this agent. An administrator can change that in the zones.',
      ),
    );
  }

  isForEveryone(hostId: string): boolean {
    return (
      !this.features.isEnabled(AGENTS_FEATURE) ||
      this.zones.some(
        (zone) =>
          zone.enabled && zone.everyone && zone.hostIds.includes(hostId),
      )
    );
  }

  private usableHosts(member: ZoneMember): 'all' | string[] {
    if (isAdministrator(member) || !this.features.isEnabled(AGENTS_FEATURE))
      return 'all';
    return unique(
      this.zones
        .filter(
          (zone) =>
            zone.enabled &&
            (zone.everyone ||
              zone.userIds.includes(member.userId) ||
              zone.groupIds.some((id) => member.groupIds?.includes(id))),
        )
        .flatMap(({ hostIds }) => hostIds),
    );
  }

  // ---- changes ----

  create(input: CreateZone): Promise<Zone> {
    return this.change(async () => {
      if (this.zones.length >= zoneLimits.zones)
        throw new ConflictException(
          errorBody(
            'zone_limit_reached',
            `Rebroid keeps at most ${zoneLimits.zones} zones.`,
          ),
        );
      const zone = this.checked({ id: randomUUID(), ...input });
      await this.save([zone]);
      return zone;
    });
  }

  update(id: string, input: UpdateZone): Promise<Zone> {
    return this.change(async () => {
      const given = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      );
      const zone = this.checked({ ...this.find(id), ...given });
      await this.save([zone]);
      return zone;
    });
  }

  remove(id: string): Promise<void> {
    return this.change(async () => {
      this.find(id);
      if (id === defaultZoneId)
        throw new ConflictException(
          errorBody('zone_is_default', 'The default zone cannot be deleted.'),
        );
      await this.rows.delete({ id });
      this.zones = this.zones.filter((zone) => zone.id !== id);
    });
  }

  /** Puts a member into these zones and takes it out of every other. */
  place(kind: ZoneMemberKind, memberId: string, zoneIds: readonly string[]) {
    return this.change(async () => {
      this.assertExist(zoneIds);
      const list = listOf[kind];
      const changed = this.zones.flatMap((zone) => {
        const isIn = zone[list].includes(memberId);
        if (isIn === zoneIds.includes(zone.id)) return [];
        const members = isIn
          ? zone[list].filter((id) => id !== memberId)
          : [...zone[list], memberId];
        return [this.checked({ ...zone, [list]: members })];
      });
      await this.save(changed);
    });
  }

  async addHost(
    hostId: string,
    zoneIds: readonly string[] = [defaultZoneId],
  ): Promise<void> {
    await this.place('hosts', hostId, zoneIds);
  }

  async removeHost(hostId: string): Promise<void> {
    await this.place('hosts', hostId, []);
  }

  assertExist(zoneIds: readonly string[]): void {
    if (zoneIds.every((id) => this.zones.some((zone) => zone.id === id)))
      return;
    throw new BadRequestException(
      errorBody('zone_not_found', 'This zone no longer exists.', {
        fields: ['zoneIds'],
      }),
    );
  }

  private find(id: string): Zone {
    const zone = this.zones.find((candidate) => candidate.id === id);
    if (!zone)
      throw new NotFoundException(
        errorBody('zone_not_found', 'This zone no longer exists.'),
      );
    return zone;
  }

  private checked(zone: Zone): Zone {
    const name = zone.name.toLowerCase();
    if (
      this.zones.some(
        (other) => other.id !== zone.id && other.name.toLowerCase() === name,
      )
    )
      throw new ConflictException(
        errorBody('zone_name_taken', 'Another zone has this name.', {
          fields: ['name'],
        }),
      );
    return {
      ...zone,
      hostIds: unique(zone.hostIds),
      userIds: unique(zone.userIds),
      groupIds: unique(zone.groupIds),
    };
  }

  private async save(changed: readonly Zone[]) {
    if (changed.length === 0) return;
    await this.rows.save([...changed]);
    const ids = new Set(changed.map(({ id }) => id));
    this.zones = [...this.zones.filter(({ id }) => !ids.has(id)), ...changed];
  }

  private change<T>(work: () => Promise<T>): Promise<T> {
    return this.changes.run('zones', work);
  }
}
