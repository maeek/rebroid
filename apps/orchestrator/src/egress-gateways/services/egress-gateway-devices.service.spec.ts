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
});
