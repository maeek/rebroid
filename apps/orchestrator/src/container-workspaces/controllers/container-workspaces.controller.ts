import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  type ContainerWorkspace,
  containerWorkspaceEventSchema,
  containerWorkspaceSchema,
  type ContainerWorkspaces,
  containerWorkspacesSchema,
  type CreateContainerWorkspace,
  createContainerWorkspaceSchema,
  type DeleteContainerWorkspace,
  deleteContainerWorkspaceSchema,
  type WorkspaceCatalog,
  workspaceCatalogSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { extraModelsOf } from '../../common/zod-to-openapi';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** The container workspaces of the caller the BFF names in its headers. */
@ApiTags('container-workspaces')
@Controller('container-workspaces')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
@ApiCallerHeaders()
@ApiExtraModels(...extraModelsOf(containerWorkspaceEventSchema))
export class ContainerWorkspacesController {
  constructor(
    private readonly workspaces: ContainerWorkspacesService,
    private readonly views: WorkspaceViews,
    private readonly images: WorkspaceCatalogService,
  ) {}

  @Get('catalog')
  @ApiOperation({
    summary:
      'The images a workspace can be made from, the limits of one account, and whether this deployment can start and show workspaces.',
  })
  @ApiOkResponse({ standardSchema: workspaceCatalogSchema })
  catalog(): WorkspaceCatalog {
    return this.images.read();
  }

  @Get()
  @ApiOperation({
    summary:
      'The workspaces the caller may see. While the container engine is silent, `unavailable` says so and those that should run are `unknown`.',
  })
  @ApiOkResponse({ standardSchema: containerWorkspacesSchema })
  list(@CallerParam() caller: Caller): Promise<ContainerWorkspaces> {
    return this.views.list(caller);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a workspace for the caller and starts it unless asked not to. A refusal creates nothing: 409 `workspace_count_reached`, `open_machine_quota_exceeded`, `workspace_limit_reached`, `workspace_host_memory`, `workspace_needs_firewall` or `workspace_network_unavailable`. The start goes on after the answer.',
  })
  @ApiOpenMachineQuota()
  @ApiCreatedResponse({ standardSchema: containerWorkspaceSchema })
  create(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Body({ schema: createContainerWorkspaceSchema })
    dto: CreateContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.create(caller, maxOpenMachines, dto);
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'One workspace. Not found when it is outside the caller’s scope, here and below.',
  })
  @ApiOkResponse({ standardSchema: containerWorkspaceSchema })
  get(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.get(caller, id);
  }

  @Post(':id/start')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Starts a workspace on the image Rebroid names now, within the limits of its owner. The image is downloaded first when the engine does not have it. The answer has the state `starting`; `problem` says later why a start failed.',
  })
  @ApiOpenMachineQuota()
  @ApiAcceptedResponse({ standardSchema: containerWorkspaceSchema })
  start(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.start(caller, maxOpenMachines, id);
  }

  @Post(':id/stop')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Stops a workspace, or ends its start. Its programs get 10 seconds to close.',
  })
  @ApiAcceptedResponse({ standardSchema: containerWorkspaceSchema })
  stop(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.stop(caller, id);
  }

  @Post(':id/delete')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Stops and deletes a workspace, and its home folder only when asked.',
  })
  @ApiAcceptedResponse({ standardSchema: containerWorkspaceSchema })
  remove(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: deleteContainerWorkspaceSchema })
    dto: DeleteContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.remove(caller, id, dto);
  }
}
