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
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  type SaveWorkspaceTemplate,
  saveWorkspaceTemplateSchema,
  type WorkspaceTemplate,
  type WorkspaceTemplates,
  workspaceTemplateSchema,
  workspaceTemplatesSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { WorkspaceTemplatesService } from '../templates/workspace-templates.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** The templates that accounts start their container workspaces from. */
@ApiTags('container-workspaces')
@Controller('container-workspaces/templates')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
@ApiCallerHeaders()
export class WorkspaceTemplatesController {
  constructor(private readonly templates: WorkspaceTemplatesService) {}

  @Get()
  @ApiOperation({
    summary:
      'The templates the caller can start from: every one in the `all` scope, otherwise those that are enabled and offered to everyone or to a group of the caller. Only the `all` scope gets `management`.',
  })
  @ApiOkResponse({ standardSchema: workspaceTemplatesSchema })
  list(@CallerParam() caller: Caller): Promise<WorkspaceTemplates> {
    return this.templates.list(caller);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a template. Forbidden outside the `all` scope, here and below. 400 names the settings that this deployment cannot give a container. 503 `workspace_key_unavailable` when there are environment variables and no keyring to seal them with.',
  })
  @ApiCreatedResponse({ standardSchema: workspaceTemplateSchema })
  create(
    @CallerParam() caller: Caller,
    @Body({ schema: saveWorkspaceTemplateSchema }) dto: SaveWorkspaceTemplate,
  ): Promise<WorkspaceTemplate> {
    return this.templates.create(caller, dto);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'One template. Not found when it is not offered to the caller.',
  })
  @ApiOkResponse({ standardSchema: workspaceTemplateSchema })
  get(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkspaceTemplate> {
    return this.templates.get(caller, id);
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'Replaces a template. Its workspaces use the change from their next start.',
  })
  @ApiOkResponse({ standardSchema: workspaceTemplateSchema })
  update(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: saveWorkspaceTemplateSchema }) dto: SaveWorkspaceTemplate,
  ): Promise<WorkspaceTemplate> {
    return this.templates.update(caller, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes a template. Its workspaces stay as they are and cannot start again.',
  })
  @ApiNoContentResponse()
  async remove(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.templates.remove(caller, id);
  }
}
