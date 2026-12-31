import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { type HttpException, Logger } from '@nestjs/common';
import { setWorkflowKeyring } from '../../database/workflow-keyring';
import type { Caller } from '../scope/caller';
import {
  type TemplateChanges,
  templateRequest,
} from '../testing/template-request';
import {
  admin,
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceSettings,
  type WorkspaceWorld,
} from '../testing/workspace-world';

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

let world: WorkspaceWorld;
let logged: string[];

beforeEach(async () => {
  logged = [];
  const keep = (...lines: unknown[]) => logged.push(JSON.stringify(lines));
  Logger.overrideLogger({ log: keep, warn: keep, error: keep, debug: keep });
  world = await openWorkspaceWorld();
});
afterEach(async () => {
  await world.close();
  Logger.overrideLogger(false);
});

const reopen = async (settings: Partial<WorkspaceSettings>) => {
  await world.close();
  world = await openWorkspaceWorld(settings);
};
const running = async (template: TemplateChanges, caller = alice) => {
  const templateId = await world.addTemplate(template);
  const { id } = await world.create(caller, { templateId });
  expect(await world.settled(id)).toBe(true);
  return { id, templateId };
};
const stop = async (id: string) => {
  await world.workspaces.stop(admin, id);
  expect(await world.settled(id)).toBe(true);
};
const edit = (templateId: string, changes: TemplateChanges) =>
  world.templates.update(admin, templateId, templateRequest(changes));
const viewOf = async (id: string) => {
  await world.settled(id);
  return world.workspaces.get(admin, id);
};
const specOf = (id: string) => world.containers.of(id).container!.spec;
const unavailable = {
  status: 409,
  response: { code: 'workspace_template_unavailable' },
};
const staff: TemplateChanges = { audience: 'groups', groupIds: ['staff'] };
const inStaff: Caller = { ...alice, groupIds: ['other', 'staff'] };

describe('who may start from a template', () => {
  it.each<[string, TemplateChanges, Caller, boolean]>([
    ['everyone', {}, alice, true],
    ['a group of the account', staff, inStaff, true],
    ['a group the account is not in', staff, alice, false],
    [
      'groups, of which it has none',
      { ...staff, groupIds: [] },
      inStaff,
      false,
    ],
    ['nobody while it is off', { enabled: false }, inStaff, false],
    ['administrators while it is off', { enabled: false }, admin, true],
    ['administrators without the group', staff, admin, true],
  ])('is %s', async (_what, template, caller, mayStart) => {
    const templateId = await world.addTemplate(template);
    const asked = world.create(caller, { templateId });
    if (mayStart) await world.settled((await asked).id);
    else {
      await expect(asked).rejects.toMatchObject(unavailable);
      expect(await world.rows.list()).toEqual([]);
    }
  });

  it('is nobody without the template', async () => {
    const templateId = await world.addTemplate();
    await world.templates.remove(admin, templateId);
    await expect(world.create(admin, { templateId })).rejects.toMatchObject(
      unavailable,
    );
  });

  it.each<[string, (templateId: string) => Promise<unknown>, Caller]>([
    ['left the group', async () => undefined, alice],
    [
      'the template is off',
      (id) => edit(id, { ...staff, enabled: false }),
      inStaff,
    ],
    [
      'the template is for others',
      (id) => edit(id, { ...staff, groupIds: ['other-staff'] }),
      inStaff,
    ],
    [
      'the template is gone',
      (id) => world.templates.remove(admin, id),
      inStaff,
    ],
  ])(
    'is asked again at the next start, when the account can no longer: %s',
    async (_what, change, caller) => {
      const { id, templateId } = await running(staff, inStaff);
      await change(templateId);
      // One that runs is not stopped, and can still be stopped and deleted.
      expect((await viewOf(id)).state).toBe('running');
      await stop(id);
      await expect(
        world.workspaces.start(caller, undefined, id),
      ).rejects.toMatchObject(unavailable);
      expect(await world.rows.find(id)).toMatchObject({
        desiredState: 'stopped',
        reservation: null,
      });
      await world.workspaces.remove(caller, id, { deleteHome: true });
      expect(await world.settled(id)).toBe(true);
    },
  );

  it('lets an administrator start it for an account that no longer may', async () => {
    const { id } = await running(staff, inStaff);
    await stop(id);
    await world.workspaces.start(admin, undefined, id);
    expect((await viewOf(id)).state).toBe('running');
  });
});

describe('what a start takes from the template', () => {
  it('reaches the row, the container and the firewall', async () => {
    const { id } = await running({
      settings: {
        memoryMb: 1_024,
        cpus: 0.5,
        idleMinutes: 15,
        clipboard: false,
        uploads: false,
        network: { internet: false, localNetworks: ['192.168.1.0/24'] },
      },
    });
    expect(await world.rows.find(id)).toMatchObject({
      memoryMb: 1_024,
      cpus: 0.5,
      idleMinutes: 15,
      clipboard: false,
      uploads: false,
      allowInternet: false,
      allowCidrs: '["192.168.1.0/24"]',
      egressGatewayId: null,
    });
    expect(specOf(id)).toMatchObject({ memoryBytes: 1024 ** 3, cpus: 0.5 });
    expect(world.firewall.targets.at(-1)).toMatchObject({
      networkPolicyAllowInternet: false,
      networkPolicyAllowCidrs: '["192.168.1.0/24"]',
    });
  });

  it('opens every local network where the template says so, and none for one saved before that was a setting', async () => {
    const { id, templateId } = await running({
      settings: { network: { allLocalNetworks: true } },
    });
    const allowed = async () =>
      JSON.parse((await world.rows.find(id))!.allowCidrs) as string[];
    expect(await allowed()).toEqual([
      '10.0.0.0/8',
      '172.16.0.0/12',
      '192.168.0.0/16',
    ]);
    await world.db.query(
      `UPDATE container_workspace_templates SET settings = json_remove(settings, '$.network.allLocalNetworks') WHERE id = ?`,
      [templateId],
    );
    await stop(id);
    await world.workspaces.start(alice, undefined, id);
    expect(await world.settled(id)).toBe(true);
    expect(await allowed()).toEqual([]);
  });

  it('changes at the next start and not before', async () => {
    const { id, templateId } = await running({ name: 'Before' });
    await edit(templateId, {
      name: 'After',
      image: { source: 'catalogue', id: 'firefox' },
      settings: { memoryMb: 1_024, uploads: false },
    });
    expect(await viewOf(id)).toMatchObject({
      name: 'Before',
      template: { id: templateId, name: 'After' },
      image: { id: 'browser' },
      memoryMb: 2_048,
    });
    expect((await world.rows.find(id))?.uploads).toBe(true);

    await stop(id);
    // The answer has it already, as the size was admitted with it.
    await expect(
      world.workspaces.start(alice, undefined, id),
    ).resolves.toMatchObject({
      name: 'Before',
      state: 'starting',
      image: { id: 'firefox' },
      memoryMb: 1_024,
    });
    expect(await world.settled(id)).toBe(true);
    expect((await world.rows.find(id))?.uploads).toBe(false);
    expect(specOf(id).image).toContain('linuxserver/firefox@sha256:');
  });

  it('gives its color to a new container, which keeps its own from then on', async () => {
    const { id, templateId } = await running({ color: 'blue' });
    expect(await viewOf(id)).toMatchObject({ color: 'blue' });

    await edit(templateId, { color: 'pink' });
    await world.workspaces.setColor(alice, id, { color: 'teal' });
    await stop(id);
    await world.workspaces.start(alice, undefined, id);
    expect(await world.settled(id)).toBe(true);
    expect(await viewOf(id)).toMatchObject({ color: 'teal' });

    await edit(templateId, {});
    await expect(world.templates.get(admin, templateId)).resolves.toMatchObject(
      { color: 'pink' },
    );
  });

  it('is refused when the deployment no longer has room for one such container', async () => {
    const templateId = await world.addTemplate({
      settings: { memoryMb: 8_192 },
    });
    await world.db.query(
      `UPDATE container_workspace_templates SET settings = replace(settings, '8192', '16384') WHERE id = ?`,
      [templateId],
    );
    await expect(world.create(admin, { templateId })).rejects.toMatchObject({
      status: 409,
      response: {
        code: 'workspace_template_unfit',
        message: expect.stringContaining('8192 MB'),
      },
    });
  });

  it('is refused to an account without a word about the settings', async () => {
    const templateId = await world.addTemplate({
      settings: { network: { localNetworks: ['192.168.7.0/24'] } },
    });
    // As after a restart with another range for the networks of containers.
    await world.db.query(
      `UPDATE container_workspace_templates SET settings = replace(settings, '192.168.7.0', '10.213.7.0') WHERE id = ?`,
      [templateId],
    );
    const refusalOf = async (caller: Caller) => {
      const error = await world
        .create(caller, { templateId })
        .catch((refused: unknown) => refused);
      expect(error).toMatchObject({
        status: 409,
        response: { code: 'workspace_template_unfit' },
      });
      return JSON.stringify((error as HttpException).getResponse());
    };
    expect(await refusalOf(admin)).toContain('10.213.7.0/24');
    expect(await refusalOf(alice)).not.toContain('10.213');
  });

  it('is refused when this release no longer has its image', async () => {
    const templateId = await world.addTemplate();
    await world.db.query(
      `UPDATE container_workspace_templates SET imageId = 'gone' WHERE id = ?`,
      [templateId],
    );
    await expect(world.create(admin, { templateId })).rejects.toMatchObject({
      status: 409,
      response: { code: 'workspace_template_unfit' },
    });
  });

  it('is refused while the keyring does not open its environment', async () => {
    const { id, templateId } = await running({
      settings: { environment: [{ name: 'API_KEY', value: 'secret-value' }] },
    });
    setWorkflowKeyring(null);
    // One that runs goes on.
    expect((await viewOf(id)).state).toBe('running');
    await stop(id);
    for (const start of [
      () => world.create(admin, { templateId }),
      () => world.workspaces.start(alice, undefined, id),
    ])
      await expect(start()).rejects.toMatchObject(unavailable);
    const plain = await world.create(alice);
    expect(await world.settled(plain.id)).toBe(true);

    setWorkflowKeyring('a'.repeat(64));
    await world.workspaces.start(alice, undefined, id);
    expect(await world.settled(id)).toBe(true);
    expect(specOf(id).env).toContain('API_KEY=secret-value');
  });

  it('is refused when this release cannot read it', async () => {
    const templateId = await world.addTemplate();
    await world.db.query(
      `UPDATE container_workspace_templates SET settings = '{"later":true}' WHERE id = ?`,
      [templateId],
    );
    await expect(world.create(admin, { templateId })).rejects.toMatchObject(
      unavailable,
    );
  });
});

it('gives the environment, arguments and command to the container alone', async () => {
  const told: unknown[] = [];
  world.changes.subscribe((change) => told.push(change));
  const { id } = await running({
    settings: {
      appArguments: '--app=https://secret-arguments.test',
      environment: [{ name: 'API_KEY', value: 'secret-value' }],
      command: ['secret-command'],
    },
  });
  expect(specOf(id).env).toEqual(
    expect.arrayContaining([
      'CHROME_CLI=--app=https://secret-arguments.test',
      'API_KEY=secret-value',
    ]),
  );
  expect(specOf(id).command).toEqual(['secret-command']);

  await world.changes.publish(id);
  for (const place of [
    await world.rows.find(id),
    await viewOf(id),
    await world.views.list(admin),
    await world.templates.list(alice),
    told,
    logged,
  ])
    expect(JSON.stringify(place)).not.toContain('secret-');
});

describe('the firewall', () => {
  const needsFirewall = {
    status: 409,
    response: { code: 'workspace_needs_firewall' },
  };

  it('is needed for each workspace by itself where the deployment opens the local network', async () => {
    await reopen({ allowLan: true });
    await world.addGateway('vpn');
    const templates = await Promise.all(
      [
        { internet: false },
        { localNetworks: ['192.168.1.0/24'] },
        { egressGatewayId: 'vpn' },
      ].map((network) => world.addTemplate({ settings: { network } })),
    );
    // As when its service is down.
    world.setMissing('feature.firewall', true);
    for (const templateId of templates) {
      await expect(world.create(alice, { templateId })).rejects.toMatchObject(
        needsFirewall,
      );
      expect(await world.templates.get(alice, templateId)).toMatchObject({
        needsFirewall: true,
      });
    }

    const { id } = await world.create();
    expect((await viewOf(id)).state).toBe('running');
  });
});

describe('an own image', () => {
  const own: TemplateChanges = {
    name: 'Own app',
    image: { source: 'own', reference: 'ghcr.io/example/app:1.0' },
  };

  it('is pulled by the name it has, and shown without it', async () => {
    const digest = `sha256:${'a'.repeat(64)}`;
    world.images.inside = {
      env: ['SELKIES_VERSION=2.3.1'],
      digests: [`ghcr.io/example/app@${digest}`],
    };
    const { id } = await running(own);
    expect(world.images.pulled).toEqual(['ghcr.io/example/app:1.0']);
    expect(specOf(id).image).toBe('ghcr.io/example/app:1.0');
    expect(specOf(id).capAdd).not.toContain('IPC_LOCK');
    const view = await viewOf(id);
    expect(view.image).toEqual({
      id: '',
      name: 'Own app',
      digest,
      selkiesVersion: '2.3.1',
      updateAvailable: false,
    });
    expect(JSON.stringify(view)).not.toContain('ghcr.io');
  });

  it('runs when it does not say which Selkies it has', async () => {
    const { id } = await running(own);
    expect((await viewOf(id)).image).toMatchObject({
      digest: '',
      selkiesVersion: '',
    });
  });

  it('is refused with another Selkies than the console shows', async () => {
    world.images.inside = { history: ['RUN install selkies-1.6.2'] };
    const templateId = await world.addTemplate(own);
    const { id } = await world.create(alice, { templateId });
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: {
        code: 'workspace_image_unsupported',
        message: expect.stringMatching(/1\.6\.2.*2\.3\.1/),
      },
    });
    expect(world.containers.calls).not.toContain('create container');
  });
});

it('shows a workspace of a deleted template, without a template', async () => {
  const { id, templateId } = await running({ name: 'Gone' });
  await world.templates.remove(admin, templateId);
  expect(await viewOf(id)).toMatchObject({
    name: 'Gone',
    template: null,
    state: 'running',
  });
  expect((await world.views.list(bob)).workspaces).toEqual([]);
});
