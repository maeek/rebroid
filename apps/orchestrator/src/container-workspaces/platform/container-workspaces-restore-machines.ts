import { Inject, Injectable } from '@nestjs/common';
import { workspaceKind } from '@rebroid/core/container-workspaces/naming';
import { localHostId } from '@rebroid/core/contracts/host-values';
import {
  OWNER_OPEN_DEVICE_LIMIT,
  type OwnerOpenDeviceLimitPort,
} from '../../open-machine-ledger/contracts/owner-open-device-limit.port';
import type {
  RestoreMachine,
  RestoreMachines,
} from '../../restore-machines/contracts/restore-machines.port';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceStatus } from '../lifecycle/workspace-status';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import type { Caller } from '../scope/caller';

/** The containers that a restore stops. It acts for no account, so it sees every one of them. */
@Injectable()
export class ContainerWorkspacesRestoreMachines implements RestoreMachines {
  readonly kind = workspaceKind;
  /** Those stopped in a clean run. A start after an abandoned restore must not open their saved files instead. */
  private readonly cleanRuns = new Set<string>();

  constructor(
    private readonly rows: ContainerWorkspacesRepository,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly status: WorkspaceStatus,
    @Inject(OWNER_OPEN_DEVICE_LIMIT)
    private readonly limits: OwnerOpenDeviceLimitPort,
    private readonly hosts: WorkspaceHosts,
  ) {}

  async list(): Promise<RestoreMachine[]> {
    return (await this.rows.list()).map(
      ({
        id,
        hostId,
        name,
        desiredState,
        reservation,
        keepHome,
        cleanRun,
      }) => ({
        id,
        name,
        // One whose agent is away cannot be stopped, and Rebroid finds out about it when the agent is back.
        running:
          (hostId === localHostId || this.hosts.stateOf(hostId) === 'ready') &&
          (desiredState === 'running' ||
            reservation !== null ||
            this.status.operation(id) !== undefined),
        losesFiles: !keepHome || cleanRun,
      }),
    );
  }

  async stopAndWait(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const { cleanRun } = await this.workspaces.visible(callerFor(null), id);
    if (cleanRun) this.cleanRuns.add(id);
    else this.cleanRuns.delete(id);
    await this.workspaces.stop(callerFor(null), id);
    const stopped = (await this.status.operation(id)?.done) ?? true;
    signal.throwIfAborted();
    if (!stopped)
      throw new Error(
        this.status.problem(id)?.message ?? 'The container did not stop.',
      );
  }

  async start(id: string) {
    const caller = callerFor(null);
    const { ownerUserId } = await this.workspaces.visible(caller, id);
    await this.workspaces.start(
      callerFor(ownerUserId),
      await this.limits.openDeviceLimit(ownerUserId),
      id,
      { clean: this.cleanRuns.delete(id) },
    );
  }
}

const callerFor = (userId: string | null): Caller => ({
  userId: userId ?? '',
  scope: 'all',
});
