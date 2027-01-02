import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { openZones } from '../../zones/testing/open-zones';
import { type TemplateChanges } from '../testing/template-request';
import {
  admin,
  alice,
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
const viewOf = async (id: string) => {
  await world.settled(id);
  return world.workspaces.get(admin, id);
};
const specOf = (id: string) => world.containers.of(id).container!.spec;
const unavailable = {
  status: 409,
  response: { code: 'workspace_template_unavailable' },
};

describe('who may start from a template', () => {
  it('is nobody but administrators in zones without this server', async () => {
    await world.close();
    world = await openWorkspaceWorld({}, openZones(['local']));
    const templateId = await world.addTemplate();
    await expect(world.create(alice, { templateId })).rejects.toMatchObject({
      response: { code: 'agent_not_allowed' },
    });
    const { id } = await world.create(admin, { templateId });
    expect(await world.settled(id)).toBe(true);
  });

  it('is nobody without the template', async () => {
    const templateId = await world.addTemplate();
    await world.templates.remove(admin, templateId);
    await expect(world.create(admin, { templateId })).rejects.toMatchObject(
      unavailable,
    );
  });
});

describe('what a start takes from the template', () => {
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
