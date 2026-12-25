import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../database/migrations';
import type { FeatureDisableBlocker } from '../feature-flags/contracts/feature-disable-blocker';
import { EgressGatewaysFeatureBlocker } from './egress-gateways-feature-blocker';
import { EgressGateway } from './persistence/egress-gateway.entity';
import { EgressGatewayDevicesService } from './services/egress-gateway-devices.service';

describe('EgressGatewaysFeatureBlocker', () => {
  let db: DataSource;
  let blocker: FeatureDisableBlocker | undefined;
  let pendingRestores: string[];
  const unregister = jest.fn();
  const features = {
    registerDisableBlocker: jest.fn((registered: FeatureDisableBlocker) => {
      blocker = registered;
      return unregister;
    }),
  };

  const addDevice = (id: string, name: string, gatewayId: string | null) =>
    db.query(
      `INSERT INTO android_devices
         (id, name, containerImage, containerName, networkName, volumeName, egressGatewayId)
       VALUES (?, ?, 'redroid', ?, ?, ?, ?)`,
      [id, name, `container-${id}`, `network-${id}`, `volume-${id}`, gatewayId],
    );

  beforeEach(async () => {
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [EgressGateway],
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    await db.getRepository(EgressGateway).save({
      id: 'gateway',
      name: 'Office VPN',
      containerName: 'gluetun',
      egressNetworkName: 'rebroid-egress-gateway',
      routeTableSlot: 0,
    });
    blocker = undefined;
    pendingRestores = [];
    const devices = new EgressGatewayDevicesService();
    const deviceRows = (where: string, values: unknown[] = []) =>
      db.query(
        `SELECT id, name FROM android_devices WHERE ${where} ORDER BY name`,
        values,
      ) as Promise<Array<{ id: string; name: string }>>;
    devices.registerRoutedDevices({
      listRouted: () => deviceRows('egressGatewayId IS NOT NULL'),
      countRouted: async () => new Map(),
      routeChanged: async () => {},
      findDevices: (ids) =>
        deviceRows(`id IN (${ids.map(() => '?').join(', ')})`, [...ids]),
    });
    devices.registerPendingRestores(async () => pendingRestores);
    const service = new EgressGatewaysFeatureBlocker(
      features as never,
      devices,
    );
    service.onModuleInit();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('guards turning off egress gateways and the firewall', () => {
    expect(blocker?.features).toEqual([
      'feature.egress-gateways',
      'feature.firewall',
    ]);
  });

  it('allows turning them off while no device uses a gateway', async () => {
    await addDevice('direct', 'Direct device', null);
    await expect(blocker?.assertCanDisable()).resolves.toBeUndefined();
  });

  it('refuses with the devices that still use a gateway', async () => {
    await addDevice('direct', 'Direct device', null);
    await addDevice('b', 'Banking', 'gateway');
    await addDevice('a', 'Shopping', 'gateway');

    const refusal = await blocker?.assertCanDisable().catch((error) => error);
    expect(refusal).toBeInstanceOf(ConflictException);
    expect((refusal as ConflictException).getResponse()).toEqual({
      statusCode: 409,
      code: 'egress_gateways_in_use',
      message:
        'These still use an egress gateway. Set devices to Direct and stop containers first: Banking, Shopping.',
      details: {
        devices: [
          { id: 'b', name: 'Banking' },
          { id: 'a', name: 'Shopping' },
        ],
      },
    });
  });

  it('refuses while a pending run restore would route a device back through a gateway', async () => {
    await addDevice('mail', 'Mail', null);
    pendingRestores = ['mail'];

    const refusal = await blocker?.assertCanDisable().catch((error) => error);
    expect((refusal as ConflictException).getResponse()).toMatchObject({
      code: 'egress_gateways_in_use',
      details: { devices: [{ id: 'mail', name: 'Mail' }] },
    });
  });
});
