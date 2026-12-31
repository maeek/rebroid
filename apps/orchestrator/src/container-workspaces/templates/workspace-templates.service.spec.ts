import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import { setWorkflowKeyring } from '../../database/workflow-keyring';
import type { Caller } from '../scope/caller';
import {
  type TemplateChanges,
  templateRequest,
} from '../testing/template-request';
import {
  admin,
  alice,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

let world: WorkspaceWorld;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
});
afterEach(() => world.close());

const create = (changes?: TemplateChanges, caller = admin) =>
  world.templates.create(caller, templateRequest(changes));
const namesFor = async (caller: Caller) =>
  (await world.templates.list(caller)).templates.map(({ name }) => name);
const refusedFor = (field: string) => ({
  status: 400,
  response: { code: 'validation', fields: [field] },
});

const secretSettings: TemplateChanges = {
  name: 'Own',
  audience: 'groups',
  groupIds: ['staff'],
  image: { source: 'own', reference: 'registry.internal/secret-image:1' },
  settings: {
    environment: [{ name: 'API_KEY', value: 'secret-value' }],
    command: ['secret-command'],
    network: { localNetworks: ['192.168.7.0/24'] },
  },
};

describe('what an account sees', () => {
  it('has none of what only administrators set', async () => {
    const { id } = await create(secretSettings);
    const caller = { ...alice, groupIds: ['staff'] };
    const seen = await world.templates.get(caller, id);
    expect(seen).toMatchObject({
      name: 'Own',
      image: { id: null, name: 'Own', category: null, downloadMb: null },
      management: null,
    });
    for (const answer of [seen, await world.templates.list(caller)])
      for (const secret of [
        'secret-',
        'registry.internal',
        '192.168.7',
        'API_KEY',
      ])
        expect(JSON.stringify(answer)).not.toContain(secret);
    await expect(world.templates.get(alice, id)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('a template of another release', () => {
  it.each([
    [
      'settings with more in them',
      `settings = json_set(settings, '$.later', 1)`,
    ],
    ['settings that are no JSON', `settings = '{'`],
    ['an image that is gone', `imageId = 'gone'`],
  ])('is shown to administrators alone: %s', async (_what, change) => {
    const { id } = await create({ name: 'Later' });
    await world.db.query(
      `UPDATE container_workspace_templates SET ${change} WHERE id = ?`,
      [id],
    );
    expect(await namesFor(alice)).toEqual(['Work']);
    const { management, image } = await world.templates.get(admin, id);
    if (change.startsWith('settings')) expect(management?.settings).toBeNull();
    else expect(image).toMatchObject({ id: 'gone', name: 'gone' });

    // Saving it again repairs it.
    await world.templates.update(admin, id, templateRequest({ name: 'Later' }));
    expect(await namesFor(alice)).toEqual(['Later', 'Work']);
  });
});

describe('the environment of a template', () => {
  const withPassword: TemplateChanges = {
    name: 'Office',
    settings: {
      environment: [{ name: 'APP_PASSWORD', value: 'secret-value' }],
    },
  };
  const rowOf = async (id: string) => {
    const [row] = await world.db.query<Record<string, unknown>[]>(
      'SELECT * FROM container_workspace_templates WHERE id = ?',
      [id],
    );
    return row;
  };
  const settingsOf = async (id: string) =>
    (await world.templates.get(admin, id)).management?.settings;

  it('is stored sealed, and opened for administrators', async () => {
    const { id } = await create(withPassword);
    const row = await rowOf(id);
    expect(JSON.stringify(row)).not.toMatch(/secret-value|APP_PASSWORD/);
    expect(row.sealedEnvironment).toEqual(expect.any(String));
    expect(await settingsOf(id)).toEqual(
      templateRequest(withPassword).settings,
    );

    await world.templates.update(admin, id, templateRequest());
    expect((await rowOf(id)).sealedEnvironment).toBeNull();
    expect((await settingsOf(id))?.environment).toEqual([]);
  });

  it('is refused without a keyring, and nothing is saved', async () => {
    setWorkflowKeyring(null);
    const refused = {
      status: 503,
      response: {
        code: 'workspace_key_unavailable',
        message: expect.stringContaining('keyring'),
      },
    };
    const id = world.defaultTemplateId;
    const before = await rowOf(id);
    await expect(create(withPassword)).rejects.toMatchObject(refused);
    await expect(
      world.templates.update(admin, id, templateRequest(withPassword)),
    ).rejects.toMatchObject(refused);
    expect(await namesFor(admin)).toEqual(['Work']);
    expect(await rowOf(id)).toEqual(before);
    await create({ name: 'Plain' });
    expect(await namesFor(alice)).toEqual(['Plain', 'Work']);
  });
});

describe('saving a template', () => {
  it.each<[string, TemplateChanges]>([
    ['image.id', { image: { source: 'catalogue', id: 'postgres' } }],
    ['settings.memoryMb', { settings: { memoryMb: 8_704 } }],
    ['settings.cpus', { settings: { cpus: 4.5 } }],
    [
      'settings.network.localNetworks',
      { settings: { network: { localNetworks: ['10.213.4.0/24'] } } },
    ],
    [
      'settings.network.localNetworks',
      { settings: { network: { localNetworks: ['10.0.0.0/8'] } } },
    ],
    [
      'settings.network.egressGatewayId',
      { settings: { network: { egressGatewayId: 'none' } } },
    ],
    [
      'settings.network.egressGatewayId',
      { settings: { network: { egressGatewayId: 'vpn', internet: false } } },
    ],
    [
      'settings.appArguments',
      {
        image: { source: 'catalogue', id: 'desktop' },
        settings: { appArguments: '--kiosk' },
      },
    ],
    [
      'settings.appArguments',
      {
        image: { source: 'own', reference: 'example/app' },
        settings: { appArguments: '--kiosk' },
      },
    ],
    [
      'settings.environment',
      {
        settings: {
          appArguments: '--kiosk',
          environment: [{ name: 'CHROME_CLI', value: '--incognito' }],
        },
      },
    ],
  ])(
    'names the field that a container cannot get: %s',
    async (field, changes) => {
      await world.addGateway('vpn');
      await expect(create(changes)).rejects.toMatchObject(refusedFor(field));
      expect(await namesFor(admin)).toEqual(['Work']);
    },
  );

  it('does not find one that is gone', async () => {
    const id = world.defaultTemplateId;
    await world.templates.remove(admin, id);
    const missing = { status: 404, response: { code: 'not_found' } };
    await expect(world.templates.remove(admin, id)).rejects.toMatchObject(
      missing,
    );
    await expect(
      world.templates.update(admin, id, templateRequest()),
    ).rejects.toMatchObject(missing);
  });

  it('tells of the containers that show its name', async () => {
    const id = await world.addStopped();
    const told: unknown[] = [];
    world.changes.subscribe((change) => {
      if (change.kind === 'changed') told.push(change.workspace.template);
    });
    const { defaultTemplateId } = world;
    await world.templates.update(
      admin,
      defaultTemplateId,
      templateRequest({ name: 'Study' }),
    );
    await world.templates.remove(admin, defaultTemplateId);
    await world.changes.publish(id);
    expect(told[0]).toEqual({ id: defaultTemplateId, name: 'Study' });
    expect(told.at(-1)).toBeNull();
  });
});
