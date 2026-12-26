import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  findWorkspaceImage,
  type StartImage,
  startImageOf,
} from '../catalog/workspace-images';
import {
  workspaceNeedsFirewall,
  workspaceTemplateUnavailable,
  workspaceTemplateUnfit,
} from '../lifecycle/workspace-errors';
import type { WorkspaceSnapshot } from '../persistence/container-workspace.entity';
import type { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import type { WorkspaceStartup } from '../runtime/workspace-container-spec';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import type { Caller } from '../scope/caller';
import { isOffered, networkOf, settingsOf } from './template-settings';
import { WorkspaceTemplateRules } from './workspace-template-rules.service';

/** What one start uses. */
export interface WorkspaceStartPlan {
  template: WorkspaceTemplate;
  /** Saved on the row. */
  snapshot: WorkspaceSnapshot;
  image: StartImage;
  /** For this start only. */
  startup: WorkspaceStartup;
}

const imageOf = ({ imageId, imageReference }: WorkspaceTemplate) => {
  if (imageReference !== null)
    return {
      image: { reference: imageReference },
      // The start finds out what is in it.
      columns: {
        imageId: '',
        imageReference,
        imageDigest: '',
        selkiesVersion: '',
      },
    };
  const offered = findWorkspaceImage(imageId ?? '');
  if (!offered)
    throw workspaceTemplateUnfit('Rebroid no longer offers this image.');
  return {
    image: startImageOf(offered),
    columns: {
      imageId: offered.id,
      imageReference: null,
      imageDigest: offered.digest,
      selkiesVersion: offered.selkiesVersion,
    },
  };
};

/** Reads from a template what a start of a workspace uses, and refuses a start that the template no longer allows. */
@Injectable()
export class WorkspaceStartPlans {
  constructor(
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly rules: WorkspaceTemplateRules,
    private readonly runtime: WorkspaceRuntimeService,
  ) {}

  /** Asked inside the transaction that admits the start, so that it is about the template as it is then. */
  async read(
    manager: EntityManager,
    caller: Caller,
    templateId: string | null,
  ): Promise<WorkspaceStartPlan> {
    const template =
      templateId === null
        ? null
        : await this.templates.find(templateId, manager);
    if (!template || !isOffered(template, caller))
      throw workspaceTemplateUnavailable();
    const settings = settingsOf(template);
    if (!settings)
      throw workspaceTemplateUnavailable(
        'The settings of the template cannot be read. An administrator must save it again.',
      );
    const { image, columns } = imageOf(template);
    const network = networkOf(settings);
    // Asked first: it can pass by itself, while the rest waits for an administrator.
    if (this.runtime.firewallMissing(network)) throw workspaceNeedsFirewall();
    const problem = this.rules.problemOf(settings);
    if (problem)
      // It names settings, which only administrators may know.
      throw workspaceTemplateUnfit(
        caller.scope === 'all' ? problem.message : undefined,
      );

    const { cpus, memoryMb, idleMinutes, clipboard, uploads, downloads } =
      settings;
    const { appArguments, command, environment } = settings;
    return {
      template,
      snapshot: {
        ...columns,
        ...network,
        cpus,
        memoryMb,
        idleMinutes,
        clipboard,
        uploads,
        downloads,
      },
      image,
      startup: { appArguments, command, environment },
    };
  }
}
