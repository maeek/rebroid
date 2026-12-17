import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { VmConsoleService } from '../console/vm-console.service';
import {
  ConsoleSettingsDto,
  ConsoleSetupResponseDto,
  MachineConsoleInfoDto,
  machineConsoleInfoDto,
  UpdateConsoleSettingsDto,
} from '../dto/vm-console.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** The console of a machine: what it can do, and its setup. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid/console')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class VmConsoleController {
  constructor(private readonly console: VmConsoleService) {}

  @Get()
  @ApiOperation({
    summary:
      'Reads what a machine’s console can do now and after its next start, from the machine’s live and stored definitions. Never includes the socket path or the password. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ type: MachineConsoleInfoDto })
  async info(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineConsoleInfoDto> {
    return machineConsoleInfoDto(
      await this.console.info(caller, { hostId, uuid }),
    );
  }

  @Post('setup')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Edits the machine’s stored definition so the console works: VNC on a Unix socket, shared, a USB tablet and, where the host supports it, a clipboard channel. Everything else stays. It never restarts a running machine, which gets the change at its next start. Not found outside the caller’s scope; 409 during a restore; 422 for a transient machine, which has no stored definition.',
  })
  @ApiOkResponse({ type: ConsoleSetupResponseDto })
  async setUp(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<ConsoleSetupResponseDto> {
    const { appliesAt } = await this.console.setUp(userContext(caller), {
      hostId,
      uuid,
    });
    return { appliesAt };
  }

  @Put('settings')
  @ApiOperation({
    summary:
      'Sets the keyboard layout of the machine’s guest, which automations type with. For the machine’s owner or `all`; the machine must be in a connected host’s snapshot. 400 for a layout that is not in the list; not found outside the caller’s scope.',
  })
  @ApiOkResponse({ type: ConsoleSettingsDto })
  async putSettings(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: UpdateConsoleSettingsDto,
  ): Promise<ConsoleSettingsDto> {
    return {
      keyboardLayout: await this.console.setKeyboardLayout(
        caller,
        { hostId, uuid },
        dto.keyboardLayout,
      ),
    };
  }
}
