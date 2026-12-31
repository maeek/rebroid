import { describe, it, expect, beforeEach } from 'vitest';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import type { LibvirtNetworkLifecyclePort } from '@rebroid/libvirt-adapter/contracts';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { HostChangeRunner } from '../lifecycle/host-change-runner';
import { NetworkActionsService } from '../lifecycle/network-actions.service';
import type { Caller } from '../scope/caller';
import {
  FakeNetworkConfig,
  fakeNetworkConfigXml,
  natNetwork,
} from '../testing/fake-network-config';
import { NetworkConfigService } from './network-config.service';

const admin: Caller = { userId: 'admin', scope: 'all' };

describe('NetworkConfigService changes', () => {
  let admission: InstanceAdmissionService;
  let port: FakeNetworkConfig;
  let config: NetworkConfigService;
  let actions: NetworkActionsService;
  let log: string[];

  beforeEach(() => {
    log = [];
    admission = new InstanceAdmissionService();
    port = new FakeNetworkConfig();
    const changes = new HostChangeRunner(admission);
    const model = {
      assertAll: () => undefined,
      readNetworkFresh: () => Promise.resolve({}),
    } as unknown as InventoryReadModel;
    config = new NetworkConfigService(
      port,
      fakeNetworkConfigXml,
      model,
      changes,
    );
    actions = new NetworkActionsService(
      {
        stop: () => Promise.resolve(void log.push('stop')),
        start: () => Promise.resolve(void log.push('start')),
      } as unknown as LibvirtNetworkLifecyclePort,
      model,
      changes,
    );
  });

  const change = async () => {
    const { revision, settings } = await config.read(admin, natNetwork);
    if (!settings) throw new Error('expected settings');
    return {
      expectedRevision: revision,
      settings: { ...settings, mtu: 1400 },
    };
  };

  it('refuses an edit while a restore is in progress', async () => {
    const edit = await change();
    const before = port.document;
    await admission.close();

    await expect(config.update(admin, natNetwork, edit)).rejects.toMatchObject({
      response: { code: 'restore_in_progress' },
    });
    expect(port.document).toBe(before);
  });

  it('does not run a restart and an edit of one network at the same time', async () => {
    const edit = await change();
    port.beforeDefine = async () => {
      log.push('define');
      await new Promise((resolve) => setImmediate(resolve));
      log.push('defined');
    };

    await Promise.all([
      config.update(admin, natNetwork, edit),
      actions.perform(admin, natNetwork, 'restart'),
    ]);

    expect(log).toEqual(['define', 'defined', 'stop', 'start']);
  });
});
