import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { openTestDatabase } from '../database/testing/open-test-database';
import type { ZoneMember } from './contracts/zones.port';
import { ZoneRow } from './persistence/zone.entity';
import { ZonesService } from './zones.service';

const lab = 'a0000000-0000-4000-8000-000000000001';
const office = 'a0000000-0000-4000-8000-000000000002';
const member = (userId: string, ...groupIds: string[]): ZoneMember => ({
  userId,
  scope: 'owner',
  groupIds,
});
const none = { enabled: true, everyone: false, userIds: [], groupIds: [] };

describe('ZonesService', () => {
  let db: DataSource;
  let agentsOn: boolean;
  let zones: ZonesService;

  const open = async () => {
    const service = new ZonesService(db.getRepository(ZoneRow), {
      isEnabled: () => agentsOn,
    });
    await service.onModuleInit();
    return service;
  };
  /** The hosts of `lab`, `office` and this server that the account may use. */
  const usable = (account: ZoneMember) =>
    ['local', lab, office].filter((hostId) => zones.mayUse(account, hostId));

  beforeEach(async () => {
    agentsOn = true;
    db = await openTestDatabase([ZoneRow]);
    zones = await open();
  });
  afterEach(() => db.destroy());

  it('starts with one zone for everybody, which takes each new host', async () => {
    await zones.addHost(lab);
    expect(zones.list()).toEqual([
      {
        ...none,
        id: 'default',
        name: 'Default',
        everyone: true,
        hostIds: ['local', lab],
      },
    ]);
    expect(usable(member('anna'))).toEqual(['local', lab]);
    expect(zones.isForEveryone(lab)).toBe(true);
  });

  it('gives an account the hosts of all its zones, its own and those of its groups', async () => {
    await zones.create({
      ...none,
      name: 'Lab',
      hostIds: [lab],
      groupIds: ['testers'],
    });
    await zones.create({
      ...none,
      name: 'Office',
      hostIds: [office],
      userIds: ['anna'],
    });
    expect(usable(member('anna', 'testers'))).toEqual(['local', lab, office]);
    expect(usable(member('anna'))).toEqual(['local', office]);
    expect(usable(member('ben', 'testers'))).toEqual(['local', lab]);
    // Without its groups an account has only what is its own.
    expect(usable({ userId: 'ben', scope: 'owner' })).toEqual(['local']);
    expect(zones.isForEveryone(lab)).toBe(false);
    expect(() => zones.assertMayUse(member('ben'), lab)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'agent_not_allowed' }),
      }),
    );
  });

  it('holds back no administrator, and nobody while agents are off', async () => {
    await zones.update('default', { enabled: false });
    expect(usable(member('anna'))).toEqual([]);
    expect(usable({ userId: 'root', scope: 'all' })).toHaveLength(3);
    // A workflow names the groups of its account alone.
    expect(usable(member('root', 'admins'))).toHaveLength(3);
    agentsOn = false;
    expect(usable(member('anna'))).toHaveLength(3);
  });

  it('puts a member into exactly the zones that are named, and refuses one that is gone', async () => {
    const { id } = await zones.create({ ...none, name: 'Lab', hostIds: [lab] });
    await zones.place('hosts', 'local', [id]);
    await zones.place('groups', 'testers', [id, 'default']);
    expect(zones.list().map((zone) => [zone.hostIds, zone.groupIds])).toEqual([
      [[], ['testers']],
      [[lab, 'local'], ['testers']],
    ]);
    await expect(zones.place('users', 'anna', [office])).rejects.toThrow(
      'no longer exists',
    );
    await zones.removeHost(lab);
    expect(zones.list()[1]!.hostIds).toEqual(['local']);
  });

  it('keeps the default zone and refuses a name twice', async () => {
    await expect(zones.remove('default')).rejects.toMatchObject({
      response: { code: 'zone_is_default' },
    });
    await expect(
      zones.create({ ...none, name: 'default', hostIds: [] }),
    ).rejects.toMatchObject({ response: { code: 'zone_name_taken' } });
  });

  it('knows its zones again after a restart', async () => {
    const { id } = await zones.create({ ...none, name: 'Lab', hostIds: [lab] });
    await zones.update(id, { name: 'Studio', userIds: ['anna', 'anna'] });
    zones = await open();
    expect(zones.list()[1]).toMatchObject({
      name: 'Studio',
      hostIds: [lab],
      userIds: ['anna'],
    });
    await zones.remove(id);
    expect((await open()).list()).toHaveLength(1);
  });
});
