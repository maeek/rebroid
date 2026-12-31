import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  type ContainerWorkspace,
  type ContainerWorkspaces,
  type CreateContainerWorkspace,
  createContainerWorkspaceSchema,
  type DeleteContainerWorkspace,
  deleteContainerWorkspaceSchema,
  type SetWorkspaceColor,
  setWorkspaceColorSchema,
  type SetWorkspaceIdleLimit,
  setWorkspaceIdleLimitSchema,
  type StartContainerWorkspace,
  startContainerWorkspaceSchema,
  type WorkspaceCatalog,
} from '@rebroid/core/contracts/container-workspaces';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { OpenMachineQuota } from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** The container workspaces of the caller the BFF names in its headers. */
@Controller('container-workspaces')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
export class ContainerWorkspacesController {
  constructor(
    private readonly workspaces: ContainerWorkspacesService,
    private readonly views: WorkspaceViews,
    private readonly images: WorkspaceCatalogService,
  ) {}

  /**
   * The images a template can be made of, the limits of one account, and
   * whether this deployment can start and show workspaces.
   */
  @Get('catalog')
  catalog(): WorkspaceCatalog {
    return this.images.read();
  }

  /**
   * The workspaces the caller may see. While the container engine is silent,
   * `unavailable` says so and those that should run are `unknown`.
   */
  @Get()
  list(@CallerParam() caller: Caller): Promise<ContainerWorkspaces> {
    return this.views.list(caller);
  }

  /**
   * Creates a workspace for the caller from a template and starts it. A refusal
   * creates nothing: 409 `workspace_template_unavailable`,
   * `workspace_template_unfit`, `workspace_count_reached`,
   * `open_machine_quota_exceeded`, `workspace_limit_reached`,
   * `workspace_host_memory`, `workspace_needs_firewall` or
   * `workspace_network_unavailable`. The start goes on after the answer.
   */
  @Post()
  @HttpCode(201)
  create(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Body({ schema: createContainerWorkspaceSchema })
    dto: CreateContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.create(caller, maxOpenMachines, dto);
  }

  /**
   * One workspace. Not found when it is outside the caller’s scope, here and
   * below.
   */
  @Get(':id')
  get(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.get(caller, id);
  }

  /**
   * Starts a workspace with what its template says now, within the limits of
   * its owner. 409 `workspace_template_unavailable` when the template is gone
   * or no longer offered to the caller, and `workspace_template_unfit` when the
   * deployment cannot give a container what it asks for. The image is
   * downloaded first when the engine does not have it. The answer has the state
   * `starting`; `problem` says later why a start failed.
   */
  @Post(':id/start')
  @HttpCode(202)
  start(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: startContainerWorkspaceSchema })
    dto: StartContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.start(caller, maxOpenMachines, id, dto);
  }

  /**
   * Stops a workspace, or ends its start. Its programs get 10 seconds to close.
   */
  @Post(':id/stop')
  @HttpCode(202)
  stop(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.stop(caller, id);
  }

  /**
   * Deletes the saved home folder of a stopped workspace, which starts with an
   * empty one next time. 409 `conflict` unless it is stopped.
   */
  @Post(':id/reset-home')
  @HttpCode(200)
  resetHome(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.resetHome(caller, id);
  }

  /**
   * Sets when the workspace stops without a viewer, in place of what its
   * template says. It counts at once and stays until it is set again.
   */
  @Put(':id/idle-limit')
  setIdleLimit(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: setWorkspaceIdleLimitSchema })
    dto: SetWorkspaceIdleLimit,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.setIdleLimit(caller, id, dto);
  }

  /**
   * Sets the color of the workspace’s icon. A new workspace takes that of its
   * template.
   */
  @Put(':id/color')
  setColor(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: setWorkspaceColorSchema }) dto: SetWorkspaceColor,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.setColor(caller, id, dto);
  }

  /** Stops and deletes a workspace, and its home folder only when asked. */
  @Post(':id/delete')
  @HttpCode(202)
  remove(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: deleteContainerWorkspaceSchema })
    dto: DeleteContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    return this.workspaces.remove(caller, id, dto);
  }
}
