import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  type CreateWorkspaceStream,
  createWorkspaceStreamSchema,
  type WorkspaceStream,
} from '@rebroid/core/contracts/container-workspace-streams';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceStreamsService } from './workspace-streams.service';

/** Gives web a ticket for the screen of a workspace. The sandboxed page of the screen opens the stream with it, through the edge. */
@Controller('container-workspaces/:id/streams')
@RequiresFeature(CONTAINER_WORKSPACES_FEATURE)
export class WorkspaceStreamsController {
  constructor(private readonly streams: WorkspaceStreamsService) {}

  /**
   * Gives a single-use ticket for the screen of a running workspace, valid for
   * 60 seconds. Not found outside the caller’s scope; 409
   * `workspace_not_running` or `workspace_relay_unavailable`; 429
   * `workspace_session_limit` over a limit.
   */
  @Post()
  create(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: createWorkspaceStreamSchema }) dto: CreateWorkspaceStream,
  ): Promise<WorkspaceStream> {
    return this.streams.mint(caller, id, dto);
  }
}
