import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  SaveWorkspaceTemplate,
  WorkspaceTemplate as WorkspaceTemplateView,
  WorkspaceTemplates,
} from '@rebroid/core/contracts/container-workspaces';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { machineColorOf } from '@rebroid/core/machines/colors';
import { randomUUID } from 'node:crypto';
import { QueryFailedError } from 'typeorm';
import { errorBody } from '../../common/errors/error-body';
import { unknownEgressGatewayError } from '../../egress-gateways/contracts/egress-routing';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { bareImageId } from '../catalog/image-ids';
import { OfferedImages } from '../catalog/offered-images.service';
import { WorkspacePlacement } from '../hosts/workspace-placement.service';
import { WorkspaceChanges } from '../lifecycle/workspace-changes';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import type { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import type { Caller } from '../scope/caller';
import { assertManager } from '../scope/assert-manager';
import {
  isOffered,
  networkOf,
  settingsColumns,
  settingsOf,
} from './template-settings';
import {
  gatewayField,
  invalidTemplate,
  WorkspaceTemplateRules,
} from './workspace-template-rules.service';

const templateNotFound = () =>
  new NotFoundException(
    errorBody('not_found', 'The container template does not exist.'),
  );

const isReferenceViolation = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: unknown }).code ===
    'SQLITE_CONSTRAINT_FOREIGNKEY';

/** The templates that administrators make and accounts start containers from. */
@Injectable()
export class WorkspaceTemplatesService {
  private readonly idleMinutes: number;

  constructor(
    config: ConfigService,
    private readonly images: OfferedImages,
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly rules: WorkspaceTemplateRules,
    private readonly placement: WorkspacePlacement,
    private readonly changes: WorkspaceChanges,
    private readonly features: FeatureFlagsService,
  ) {
    this.idleMinutes = config.getOrThrow<number>(
      'app.containerWorkspaces.idleMinutes',
    );
  }

  /** What the caller can start from, and for administrators every template. */
  async list(caller: Caller): Promise<WorkspaceTemplates> {
    const templates = await this.templates.list();
    const counts = await this.countsFor(caller);
    return {
      templates: templates
        .filter((template) => this.isShown(template, caller))
        .map((template) => this.view(template, counts)),
    };
  }

  async get(caller: Caller, id: string): Promise<WorkspaceTemplateView> {
    const template = await this.templates.find(id);
    if (!template || !this.isShown(template, caller)) throw templateNotFound();
    return this.view(template, await this.countsFor(caller));
  }

  async create(
    caller: Caller,
    request: SaveWorkspaceTemplate,
  ): Promise<WorkspaceTemplateView> {
    assertManager(caller);
    const template = await this.save(request, async () => {
      const id = randomUUID();
      const now = new Date();
      const row = {
        id,
        ...this.columnsOf(id, request),
        color: request.color ?? null,
        hostIds:
          request.servers === undefined ? [localHostId] : request.servers,
        createdAt: now,
        updatedAt: now,
      };
      await this.templates.insert(row);
      return row;
    });
    return this.view(template, new Map());
  }

  /** Containers that run keep what they started with. The others get the change at their next start. */
  async update(
    caller: Caller,
    id: string,
    request: SaveWorkspaceTemplate,
  ): Promise<WorkspaceTemplateView> {
    assertManager(caller);
    const servers =
      request.servers === undefined
        ? (await this.templates.find(id))?.hostIds
        : request.servers;
    await this.save({ ...request, servers }, async () => {
      const replaced = await this.templates.replace({
        id,
        ...this.columnsOf(id, request),
        ...(request.servers !== undefined && { hostIds: request.servers }),
        updatedAt: new Date(),
      });
      if (!replaced) throw templateNotFound();
    });
    await this.publishWorkspacesOf(id);
    return this.get(caller, id);
  }

  /** Its containers stay, and can no longer start. */
  async remove(caller: Caller, id: string) {
    assertManager(caller);
    if (!(await this.templates.delete(id))) throw templateNotFound();
    await this.publishWorkspacesOf(id);
  }

  /** A template that could not start is of use only to who can change it. */
  private isShown(template: WorkspaceTemplate, caller: Caller) {
    if (caller.scope === 'all') return true;
    return (
      isOffered(template, caller) &&
      settingsOf(template) !== null &&
      (template.imageId === null ||
        this.images.find(template.imageId) !== undefined)
    );
  }

  /** The gateway's features cannot be turned off between the check and the write, which both see it used. */
  private save<T>(
    { image, servers, settings }: SaveWorkspaceTemplate,
    write: () => Promise<T>,
  ): Promise<T> {
    return this.features.runWithStableFlags(async () => {
      const problem =
        this.rules.imageProblemOf(image, settings) ??
        this.rules.problemOf(settings) ??
        this.rules.serversProblemOf(servers, settings);
      if (problem) throw invalidTemplate(problem);
      await this.rules.assertGatewayExists(settings.network.egressGatewayId);
      try {
        return await write();
      } catch (error) {
        // The gateway was deleted meanwhile.
        if (isReferenceViolation(error))
          throw unknownEgressGatewayError(gatewayField);
        throw error;
      }
    });
  }

  private columnsOf(
    id: string,
    {
      image,
      name,
      settings,
      servers: _servers,
      ...template
    }: SaveWorkspaceTemplate,
  ) {
    return {
      ...template,
      name: name.trim(),
      imageId: image.source === 'catalogue' ? image.id : null,
      imageReference: image.source === 'own' ? image.reference : null,
      ...settingsColumns(id, settings),
    };
  }

  /** Null for a caller who does not manage templates. */
  private countsFor({ scope }: Caller) {
    return scope === 'all' ? this.workspaces.countByTemplate() : null;
  }

  /** `counts` has the containers of each template, and null hides all that only administrators see. */
  private view(
    template: WorkspaceTemplate,
    counts: ReadonlyMap<string | null, number> | null,
  ): WorkspaceTemplateView {
    const { id, name, imageId, audience, groupIds, imageReference } = template;
    const settings = settingsOf(template);
    const image = imageId === null ? undefined : this.images.find(imageId);
    return {
      id,
      name,
      color: machineColorOf(template.color),
      description: template.description,
      enabled: template.enabled,
      image: {
        id: imageId,
        // An own image has no name but its reference, which is not for everybody.
        name: image?.name ?? (imageId === null ? name : bareImageId(imageId)),
        category: (image?.category ??
          null) as WorkspaceTemplateView['image']['category'],
        downloadMb: image?.downloadMb ?? null,
      },
      home: template.home,
      containersPerUser: template.containersPerUser,
      idleMinutes: (settings?.idleMinutes ?? this.idleMinutes) || null,
      needsFirewall: this.placement.firewallMissing(
        template.hostIds,
        settings ? networkOf(settings) : undefined,
      ),
      management: counts && {
        audience,
        groupIds,
        imageReference,
        settings,
        containers: counts.get(id) ?? 0,
        servers: template.hostIds,
      },
      createdAt: template.createdAt.toISOString(),
      updatedAt: template.updatedAt.toISOString(),
    };
  }

  /** They show the name of their template. */
  private async publishWorkspacesOf(id: string) {
    for (const workspace of await this.workspaces.listFromTemplate(id))
      void this.changes.publish(workspace.id);
  }
}
