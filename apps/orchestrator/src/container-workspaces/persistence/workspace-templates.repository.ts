import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { registryIdOf } from '../catalog/image-ids';
import { WorkspaceTemplate } from './workspace-template.entity';

/** The workspace templates. */
@Injectable()
export class WorkspaceTemplatesRepository implements OnModuleInit {
  /** For the views of workspaces, which cannot wait for the database. */
  private readonly names = new Map<string, string>();

  constructor(
    @InjectRepository(WorkspaceTemplate)
    private readonly rows: Repository<WorkspaceTemplate>,
  ) {}

  async onModuleInit() {
    for (const { id, name } of await this.list()) this.names.set(id, name);
  }

  /** Null when there is no such template. */
  nameOf(id: string): string | null {
    return this.names.get(id) ?? null;
  }

  list(): Promise<WorkspaceTemplate[]> {
    return this.rows.find({ order: { name: 'ASC', id: 'ASC' } });
  }

  count(): Promise<number> {
    return this.rows.count();
  }

  /** How many templates use an image of each added registry. */
  async countByRegistry(): Promise<ReadonlyMap<string, number>> {
    const counts = new Map<string, number>();
    for (const { imageId } of await this.rows.find({
      select: { id: true, imageId: true },
    })) {
      const registryId = imageId === null ? null : registryIdOf(imageId);
      if (registryId !== null)
        counts.set(registryId, (counts.get(registryId) ?? 0) + 1);
    }
    return counts;
  }

  find(id: string, manager = this.rows.manager) {
    return manager.getRepository(WorkspaceTemplate).findOneBy({ id });
  }

  /** Those whose containers use the gateway, or any gateway when none is given. */
  listRouted(gatewayId?: string): Promise<WorkspaceTemplate[]> {
    return this.rows.findBy({ egressGatewayId: gatewayId ?? Not(IsNull()) });
  }

  async insert(template: WorkspaceTemplate) {
    await this.rows.insert(template);
    this.names.set(template.id, template.name);
  }

  /** False when it was deleted meanwhile. A colour or the hosts left out stay. */
  async replace({
    id,
    ...template
  }: Omit<WorkspaceTemplate, 'color' | 'createdAt' | 'hostIds'> &
    Partial<Pick<WorkspaceTemplate, 'color' | 'hostIds'>>) {
    const { affected } = await this.rows.update({ id }, template);
    if (affected) this.names.set(id, template.name);
    return Boolean(affected);
  }

  /** False when there was none. */
  async delete(id: string) {
    const { affected } = await this.rows.delete({ id });
    this.names.delete(id);
    return Boolean(affected);
  }
}
