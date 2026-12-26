import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type WorkspaceRegistryFile,
  workspaceRegistryFileSchema,
} from '@rebroid/core/contracts/workspace-registries';
import type { Repository } from 'typeorm';
import { WorkspaceRegistryRow } from './workspace-registry.entity';

export interface StoredWorkspaceRegistry {
  id: string;
  url: string;
  file: WorkspaceRegistryFile;
  refreshedAt: Date;
  createdAt: Date;
}

const collator = new Intl.Collator('en', { numeric: true });

/** The added registries. They are also in memory, for the views of workspaces, which cannot wait for the database. */
@Injectable()
export class WorkspaceRegistriesRepository implements OnModuleInit {
  private readonly logger = new Logger(WorkspaceRegistriesRepository.name);
  private readonly stored = new Map<string, StoredWorkspaceRegistry>();

  constructor(
    @InjectRepository(WorkspaceRegistryRow)
    private readonly rows: Repository<WorkspaceRegistryRow>,
  ) {}

  async onModuleInit() {
    for (const row of await this.rows.find())
      this.stored.set(row.id, { ...row, file: this.fileOf(row) });
  }

  list(): StoredWorkspaceRegistry[] {
    return [...this.stored.values()].sort(
      (left, right) =>
        collator.compare(left.file.name, right.file.name) ||
        collator.compare(left.id, right.id),
    );
  }

  find(id: string) {
    return this.stored.get(id);
  }

  async insert(registry: StoredWorkspaceRegistry) {
    await this.rows.insert({
      ...registry,
      file: JSON.stringify(registry.file),
    });
    this.stored.set(registry.id, registry);
  }

  /** False when it was deleted meanwhile. */
  async replace({
    id,
    ...registry
  }: Omit<StoredWorkspaceRegistry, 'createdAt'>) {
    const { affected } = await this.rows.update(
      { id },
      { ...registry, file: JSON.stringify(registry.file) },
    );
    const before = this.stored.get(id);
    if (!affected || !before) return false;
    this.stored.set(id, { ...before, ...registry });
    return true;
  }

  /** False when there was none. */
  async delete(id: string) {
    const { affected } = await this.rows.delete({ id });
    this.stored.delete(id);
    return Boolean(affected);
  }

  /** A file that this release cannot read has no images until an administrator reads it again. */
  private fileOf({ id, url, file }: WorkspaceRegistryRow) {
    try {
      return workspaceRegistryFileSchema.parse(JSON.parse(file));
    } catch {
      this.logger.warn(
        `The stored file of image registry ${id} is unreadable.`,
      );
      return { version: 1 as const, name: new URL(url).host, images: [] };
    }
  }
}
