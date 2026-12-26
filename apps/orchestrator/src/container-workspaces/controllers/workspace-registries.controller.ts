import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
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
  type SaveWorkspaceRegistry,
  saveWorkspaceRegistrySchema,
  type WorkspaceRegistries,
  type WorkspaceRegistry,
  workspaceRegistriesSchema,
  workspaceRegistrySchema,
} from '@rebroid/core/contracts/workspace-registries';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { WorkspaceRegistriesService } from '../registries/workspace-registries.service';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** The links to catalogues of images that administrators add to those of the release. */
@ApiTags('container-workspaces')
@Controller('container-workspaces/registries')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
@ApiCallerHeaders()
export class WorkspaceRegistriesController {
  constructor(private readonly registries: WorkspaceRegistriesService) {}

  @Get()
  @ApiOperation({
    summary:
      'The added registries. Forbidden outside the `all` scope, here and below.',
  })
  @ApiOkResponse({ standardSchema: workspaceRegistriesSchema })
  list(@CallerParam() caller: Caller): Promise<WorkspaceRegistries> {
    return this.registries.list(caller);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Reads the file behind a link and offers its images. 502 `workspace_registry_unavailable` when it cannot be read, 400 `workspace_registry_invalid` when it is not a catalogue, and 409 when the link was added before.',
  })
  @ApiCreatedResponse({ standardSchema: workspaceRegistrySchema })
  add(
    @CallerParam() caller: Caller,
    @Body({ schema: saveWorkspaceRegistrySchema }) dto: SaveWorkspaceRegistry,
  ): Promise<WorkspaceRegistry> {
    return this.registries.add(caller, dto);
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'Reads the file again, behind the same link or another one, with the refusals of an added one. Workspaces use the images it names from their next start.',
  })
  @ApiOkResponse({ standardSchema: workspaceRegistrySchema })
  update(
    @CallerParam() caller: Caller,
    @Param('id') id: string,
    @Body({ schema: saveWorkspaceRegistrySchema }) dto: SaveWorkspaceRegistry,
  ): Promise<WorkspaceRegistry> {
    return this.registries.update(caller, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Removes a registry. Templates that use its images stay and cannot start.',
  })
  @ApiNoContentResponse()
  async remove(
    @CallerParam() caller: Caller,
    @Param('id') id: string,
  ): Promise<void> {
    await this.registries.remove(caller, id);
  }
}
