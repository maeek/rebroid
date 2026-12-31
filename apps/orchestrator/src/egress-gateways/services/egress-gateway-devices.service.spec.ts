import { describe, it, expect } from 'vitest';
import type { EgressGatewayDevice } from '../contracts/egress-gateways.port';
import { EgressGatewayDevicesService } from './egress-gateway-devices.service';

const devices: Record<
  string,
  EgressGatewayDevice & { gatewayId: string | null }
> = {
  banking: { id: 'banking', name: 'Banking', gatewayId: 'office' },
  shopping: { id: 'shopping', name: 'Shopping', gatewayId: 'home' },
  mail: { id: 'mail', name: 'Mail', gatewayId: null },
};

const routedSource = {
  listRouted: async (gatewayId?: string) =>
    Object.values(devices)
      .filter((device) =>
        gatewayId === undefined
          ? device.gatewayId !== null
          : device.gatewayId === gatewayId,
      )
      .map(({ id, name }) => ({ id, name })),
  countRouted: async () => new Map([['office', 1]]),
  routeChanged: async () => {},
  findDevices: async (ids: readonly string[]) =>
    ids.flatMap((id) => (devices[id] ? [{ id, name: devices[id].name }] : [])),
};

describe('EgressGatewayDevicesService', () => {
  it('lists routed devices and devices a pending run restore routes back, by name', async () => {
    const service = new EgressGatewayDevicesService();
    service.registerRoutedDevices(routedSource);
    // Mail is Direct during a run that found it on the office gateway; a removed device restores nothing.
    service.registerPendingRestores(async (gatewayId) =>
      gatewayId === 'home' ? [] : ['mail', 'removed', 'banking'],
    );

    await expect(service.listUsing('office')).resolves.toEqual([
      { id: 'banking', name: 'Banking' },
      { id: 'mail', name: 'Mail' },
    ]);
    await expect(service.listUsing()).resolves.toEqual([
      { id: 'banking', name: 'Banking' },
      { id: 'mail', name: 'Mail' },
      { id: 'shopping', name: 'Shopping' },
    ]);
    await expect(service.listUsing('home')).resolves.toEqual([
      { id: 'shopping', name: 'Shopping' },
    ]);
  });

  it('says what is no device', async () => {
    const service = new EgressGatewayDevicesService();
    service.registerRoutedDevices(routedSource);
    const users: EgressGatewayDevice[] = [
      { id: 'work', name: 'Work', kind: 'workspace' },
      { id: 'browser', name: 'Browser', kind: 'container' },
    ];
    service.registerRoutedDevices({
      listRouted: async () => users,
      countRouted: async () => new Map(),
      routeChanged: async () => {},
      findDevices: async () => [],
    });
    service.registerPendingRestores(async () => ['mail']);

    await expect(service.listUsing('office')).resolves.toEqual([
      { id: 'banking', name: 'Banking' },
      { id: 'browser', name: 'Browser', kind: 'container' },
      { id: 'mail', name: 'Mail' },
      { id: 'work', name: 'Work', kind: 'workspace' },
    ]);
  });

  it('counts only devices routed now, and stops using a removed source', async () => {
    const service = new EgressGatewayDevicesService();
    const unregister = service.registerRoutedDevices(routedSource);
    await expect(service.countRouted()).resolves.toEqual(
      new Map([['office', 1]]),
    );

    unregister();

    await expect(service.countRouted()).resolves.toEqual(new Map());
    await expect(service.listUsing()).resolves.toEqual([]);
  });

  it('sees a device a run switches away between its two reads', async () => {
    // A run records the restore, then changes the route. Reading the routes
    // before the records sees the device in one of the two places.
    let record: string[] = [];
    let gatewayId: string | null = 'office';
    let reads = 0;
    const switchAfterFirstRead = () => {
      reads += 1;
      if (reads !== 1) return;
      record = ['banking'];
      gatewayId = null;
    };
    const service = new EgressGatewayDevicesService();
    service.registerRoutedDevices({
      listRouted: async () => {
        const routed =
          gatewayId === 'office' ? [{ id: 'banking', name: 'Banking' }] : [];
        switchAfterFirstRead();
        return routed;
      },
      countRouted: async () => new Map(),
      routeChanged: async () => {},
      findDevices: async (ids) => ids.map((id) => ({ id, name: 'Banking' })),
    });
    service.registerPendingRestores(async () => {
      const pending = record;
      switchAfterFirstRead();
      return pending;
    });

    await expect(service.listUsing('office')).resolves.toEqual([
      { id: 'banking', name: 'Banking' },
    ]);
  });
});
