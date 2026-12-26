import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  SaveWorkspaceRegistry,
  WorkspaceRegistries,
  WorkspaceRegistry,
} from '@rebroid/core/contracts/workspace-registries';
import { randomBytes } from 'node:crypto';
import { QueryFailedError } from 'typeorm';
import { errorBody } from '../../common/errors/error-body';
import { workspaceImages } from '../catalog/workspace-images';
import {
  type StoredWorkspaceRegistry,
  WorkspaceRegistriesRepository,
} from '../persistence/workspace-registries.repository';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import { assertManager } from '../scope/assert-manager';
import type { Caller } from '../scope/caller';
import { readRegistryFile } from './read-registry-file';

const registryNotFound = () =>
  new NotFoundException(
    errorBody('not_found', 'The image registry does not exist.'),
  );

const isDuplicate = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE';

const refuseDuplicate = async <T>(write: () => Promise<T>) => {
  try {
    return await write();
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    throw new ConflictException(
      errorBody('conflict', 'This link was already added.', {
        fields: ['url'],
      }),
    );
  }
};

/**
 * The links to catalogues of images. A file is read only when an administrator
 * adds or updates its link, so nobody else changes what runs on this server.
 */
@Injectable()
export class WorkspaceRegistriesService {
  constructor(
    private readonly registries: WorkspaceRegistriesRepository,
    private readonly templates: WorkspaceTemplatesRepository,
  ) {}

  async list(caller: Caller): Promise<WorkspaceRegistries> {
    assertManager(caller);
    const counts = await this.templates.countByRegistry();
    return {
      builtInImages: workspaceImages.length,
      registries: this.registries
        .list()
        .map((registry) => this.view(registry, counts)),
    };
  }

  async add(
    caller: Caller,
    { url }: SaveWorkspaceRegistry,
  ): Promise<WorkspaceRegistry> {
    assertManager(caller);
    const file = await readRegistryFile(url);
    const now = new Date();
    const registry = {
      id: randomBytes(6).toString('hex'),
      url,
      file,
      refreshedAt: now,
      createdAt: now,
    };
    await refuseDuplicate(() => this.registries.insert(registry));
    return this.view(registry, new Map());
  }

  /** Reads the file again, behind the same link or another one. A refusal keeps what was there. */
  async update(
    caller: Caller,
    id: string,
    { url }: SaveWorkspaceRegistry,
  ): Promise<WorkspaceRegistry> {
    assertManager(caller);
    if (!this.registries.find(id)) throw registryNotFound();
    const registry = {
      id,
      url,
      file: await readRegistryFile(url),
      refreshedAt: new Date(),
    };
    if (!(await refuseDuplicate(() => this.registries.replace(registry))))
      throw registryNotFound();
    return this.view(registry, await this.templates.countByRegistry());
  }

  /** The templates that use its images stay, and nothing starts from them until they get another image. */
  async remove(caller: Caller, id: string) {
    assertManager(caller);
    if (!(await this.registries.delete(id))) throw registryNotFound();
  }

  private view(
    { id, url, file, refreshedAt }: Omit<StoredWorkspaceRegistry, 'createdAt'>,
    templates: ReadonlyMap<string, number>,
  ): WorkspaceRegistry {
    return {
      id,
      url,
      name: file.name,
      images: file.images.length,
      templates: templates.get(id) ?? 0,
      refreshedAt: refreshedAt.toISOString(),
    };
  }
}
