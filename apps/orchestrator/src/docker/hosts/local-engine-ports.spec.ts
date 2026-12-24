import type { ConfigService } from '@nestjs/config';
import {
  fakeContainer,
  fakeId,
  fakeNetwork,
  openFakeEngine,
  type FakeEngine,
} from '@rebroid/engine-adapter/testing';
import type { DockerEngineService } from '../engine/services/docker-engine.service';
import type { DockerInventoryService } from '../inventory/docker-inventory.service';
import {
  createLocalEnginePorts,
  localEngineGuard,
  localRef,
} from './local-engine-ports';

const ownId = 'a1b2c3d4e5f6'.padEnd(64, '0');
const engine = {
  orchestratorHostname: 'a1b2c3d4e5f6',
  resourcePrefix: 'rebroid',
};
const guardWith = (settings: Record<string, string> = {}) =>
  localEngineGuard(engine, { get: (key: string) => settings[key] });

describe(localEngineGuard.name, () => {
  it.each([
    ['its id', fakeContainer({ name: 'rebroid', id: ownId, hostname: 'x' })],
    [
      'its hostname',
      fakeContainer({ name: 'rebroid', hostname: 'a1b2c3d4e5f6' }),
    ],
  ])('knows the orchestrator by %s', (_, container) => {
    expect(guardWith().container(container)).toBe(
      'The orchestrator container cannot change its own state.',
    );
  });

  it('lets every other container change', () => {
    expect(guardWith().container(fakeContainer({ name: 'db' }))).toBeNull();
  });

  it('keeps the display sidecar on its networks, by default name or setting', () => {
    const network = fakeNetwork('lab');
    const detach = (name: string, settings?: Record<string, string>) =>
      guardWith(settings).networkDetach(network, fakeContainer({ name }));
    expect(detach('rebroid-display-sidecar')).toMatch(/service containers/);
    expect(
      detach('screens', { 'app.displaySidecar.containerName': 'screens' }),
    ).toMatch(/service containers/);
    expect(
      detach('screens', {
        'app.displaySidecar.containerId': fakeId('screens'),
      }),
    ).toMatch(/service containers/);
    expect(detach('db')).toBeNull();
  });
});

describe(createLocalEnginePorts.name, () => {
  let fake: FakeEngine;

  beforeEach(async () => {
    fake = await openFakeEngine();
  });

  afterEach(() => fake.close());

  it('sends a forced removal again while the engine is busy with an earlier one', async () => {
    let busy = true;
    fake.on(/^DELETE /, (_request, response) => {
      response.writeHead(busy ? 409 : 204, {
        'Content-Type': 'application/json',
      });
      response.end(
        busy
          ? '{"message":"removal of container db is already in progress"}'
          : undefined,
      );
      busy = false;
    });
    const ports = createLocalEnginePorts(
      fake.engine as unknown as DockerEngineService,
      {} as DockerInventoryService,
      { get: () => undefined } as unknown as ConfigService,
    );
    await ports.containers.remove(localRef('db'), { force: true });
    expect(fake.changes()).toHaveLength(2);
  });
});
