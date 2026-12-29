import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AutomaticUpdateResult } from '@rebroid/core/contracts/docker-values';
import { In, type Repository } from 'typeorm';
import { ContainerAutomaticUpdate } from './container-automatic-update.entity';

export type ContainerKey = Pick<
  ContainerAutomaticUpdate,
  'hostId' | 'containerName'
>;
type Settings = Pick<
  ContainerAutomaticUpdate,
  keyof ContainerKey | 'containerId' | 'enabled' | 'delayDays'
>;
/** What a look at a container found out. The settings are the administrator's. */
type Findings = Partial<
  Omit<ContainerAutomaticUpdate, keyof ContainerKey | 'enabled' | 'delayDays'>
>;

const isSame = (one: ContainerKey, other: ContainerKey) =>
  one.hostId === other.hostId && one.containerName === other.containerName;

/** The automatic updates of containers by host and name, and which of them runs now. */
@Injectable()
export class AutomaticUpdatesRepository {
  private readonly updating = new Set<ContainerKey>();

  constructor(
    @InjectRepository(ContainerAutomaticUpdate)
    private readonly rows: Repository<ContainerAutomaticUpdate>,
  ) {}

  enabled(): Promise<ContainerAutomaticUpdate[]> {
    return this.rows.findBy({ enabled: true });
  }

  ofHost(hostId: string): Promise<ContainerAutomaticUpdate[]> {
    return this.rows.findBy({ hostId });
  }

  find({
    hostId,
    containerName,
  }: ContainerKey): Promise<ContainerAutomaticUpdate | null> {
    return this.rows.findOneBy({ hostId, containerName });
  }

  async set(settings: Settings): Promise<void> {
    await this.rows.upsert(settings, ['hostId', 'containerName']);
  }

  async note(
    { hostId, containerName }: ContainerKey,
    findings: Findings,
  ): Promise<void> {
    await this.rows.update({ hostId, containerName }, findings);
  }

  /** Follows a container to its new name. What was kept under that name was about another one. */
  async rename(key: ContainerKey, containerName: string): Promise<void> {
    const { hostId } = key;
    await this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(ContainerAutomaticUpdate);
      await rows.delete({ hostId, containerName });
      await rows.update(
        { hostId, containerName: key.containerName },
        { containerName },
      );
    });
    for (const running of this.updating)
      if (isSame(running, key)) running.containerName = containerName;
  }

  async forget({ hostId, containerName }: ContainerKey): Promise<void> {
    await this.rows.delete({ hostId, containerName });
  }

  async forgetOtherHosts(isKnown: (hostId: string) => boolean): Promise<void> {
    const kept = await this.rows
      .createQueryBuilder('row')
      .select('DISTINCT row.hostId', 'hostId')
      .getRawMany<{ hostId: string }>();
    const gone = kept
      .map(({ hostId }) => hostId)
      .filter((hostId) => !isKnown(hostId));
    if (gone.length > 0) await this.rows.delete({ hostId: In(gone) });
  }

  /** The key of an update that runs until `finish`. It follows the container when somebody renames it. */
  begin({ hostId, containerName }: ContainerKey): ContainerKey {
    const running = { hostId, containerName };
    this.updating.add(running);
    return running;
  }

  finish(running: ContainerKey) {
    this.updating.delete(running);
  }

  /** An update that was started and is not running any more has lost its end, over a restart too. */
  resultOf(row: ContainerAutomaticUpdate): AutomaticUpdateResult | null {
    if (row.result !== 'updating') return row.result;
    return [...this.updating].some((running) => isSame(running, row))
      ? 'updating'
      : 'uncertain';
  }
}
