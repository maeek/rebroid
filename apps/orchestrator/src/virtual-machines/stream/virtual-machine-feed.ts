import { Injectable } from '@nestjs/common';
import type {
  BrowserFeed,
  BrowserGrant,
} from '../../browser-events/contracts/browser-feed.port';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { ScopedFeed } from './scoped-feed';

/** The machines and host states an account sees, on the console's live stream. */
@Injectable()
export class VirtualMachineFeed implements BrowserFeed {
  readonly feature = VIRTUAL_MACHINES_FEATURE;

  constructor(
    private readonly model: InventoryReadModel,
    private readonly automation: ConsoleAutomationState,
  ) {}

  open({ userId, scope }: BrowserGrant, send: (event: object) => void) {
    // Subscribe and take the snapshot in one turn, so no change falls between them.
    const feed = new ScopedFeed({ userId, scope }, this.model);
    const stopModel = this.model.subscribe((event) => {
      for (const translated of feed.translate(event)) send(translated);
    });
    const stopAutomation = this.automation.subscribe((ref, view) => {
      for (const translated of feed.console(ref, view)) send(translated);
    });
    const { hosts, machines } = this.model.snapshotAll();
    send(feed.snapshot(hosts, machines, this.automation.activeViews()));
    return () => {
      stopModel();
      stopAutomation();
    };
  }
}
