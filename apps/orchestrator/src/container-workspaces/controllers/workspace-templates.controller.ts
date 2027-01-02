import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  type SaveWorkspaceTemplate,
  saveWorkspaceTemplateSchema,
  type WorkspaceServers,
  type WorkspaceTemplate,
  type WorkspaceTemplates,
} from '@rebroid/core/contracts/container-workspaces';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';
import { assertManager } from '../scope/assert-manager';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { WorkspaceTemplatesService } from '../templates/workspace-templates.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** The templates that accounts start their container workspaces from. */
@Controller('container-workspaces/templates')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
export class WorkspaceTemplatesController {
  constructor(
    private readonly templates: WorkspaceTemplatesService,
    private readonly hosts: WorkspaceHosts,
  ) {}

  /**
   * The templates the caller can start from: every one in the `all` scope,
   * otherwise those that are enabled and offered to everyone or to a group of
   * the caller. Only the `all` scope gets `management`.
   */
  @Get()
  list(@CallerParam() caller: Caller): Promise<WorkspaceTemplates> {
    return this.templates.list(caller);
  }

  /**
   * Creates a template. Forbidden outside the `all` scope, here and below. 400
   * names the settings that this deployment cannot give a container. 503
   * `workspace_key_unavailable` when there are environment variables and no
   * keyring to seal them with.
   */
  @Post()
  @HttpCode(201)
  create(
    @CallerParam() caller: Caller,
    @Body({ schema: saveWorkspaceTemplateSchema }) dto: SaveWorkspaceTemplate,
  ): Promise<WorkspaceTemplate> {
    return this.templates.create(caller, dto);
  }

  /**
   * The servers a template can put its containers on: Rebroid's own, and those
   * of the agents whose Docker is on. Forbidden outside the `all` scope.
   */
  @Get('servers')
  servers(@CallerParam() caller: Caller): Promise<WorkspaceServers> {
    assertManager(caller);
    return this.hosts.describe();
  }

  /** One template. Not found when it is not offered to the caller. */
  @Get(':id')
  get(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkspaceTemplate> {
    return this.templates.get(caller, id);
  }

  /**
   * Replaces a template. Its workspaces use the change from their next start.
   */
  @Put(':id')
  update(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: saveWorkspaceTemplateSchema }) dto: SaveWorkspaceTemplate,
  ): Promise<WorkspaceTemplate> {
    return this.templates.update(caller, id, dto);
  }

  /**
   * Deletes a template. Its workspaces stay as they are and cannot start again.
   */
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.templates.remove(caller, id);
  }
}
