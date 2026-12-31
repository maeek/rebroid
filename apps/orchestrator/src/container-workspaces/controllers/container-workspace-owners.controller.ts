import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  type ClearedWorkspaceOwners,
  type ClearWorkspaceOwners,
  clearWorkspaceOwnersSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';

/**
 * For the web service only. Not behind the feature flag: deleting a user must
 * clear their workspaces' owner even while container workspaces are turned off.
 */
@Controller('container-workspaces/owners')
export class ContainerWorkspaceOwnersController {
  constructor(private readonly workspaces: ContainerWorkspacesService) {}

  /**
   * Remove the supplied deleted accounts as owner of their workspaces, and stop
   * those that run. The workspaces and their home folders stay. The stops go on
   * after the answer.
   */
  @Post('clear')
  @HttpCode(200)
  async clear(
    @Body({ schema: clearWorkspaceOwnersSchema }) dto: ClearWorkspaceOwners,
  ): Promise<ClearedWorkspaceOwners> {
    return { cleared: await this.workspaces.clearOwners(dto.ownerUserIds) };
  }
}
