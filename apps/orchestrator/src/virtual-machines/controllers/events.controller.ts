import { Controller, HttpCode, Post, UseInterceptors } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { VirtualMachineStreamTokenDto } from '../dto/inventory-stream.dto';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { VirtualMachineEventStreamService } from '../stream/virtual-machine-event-stream.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** Mints the token that opens the live stream. The WebSocket itself is registered on the HTTP server. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/events')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class VirtualMachineEventsController {
  constructor(private readonly stream: VirtualMachineEventStreamService) {}

  @Post('token')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'A single-use token for the WebSocket at /api/v1/virtual-machines/events/ws, valid for the caller’s scope. The stream ends when the token’s lifetime does.',
  })
  @ApiCreatedResponse({ type: VirtualMachineStreamTokenDto })
  createToken(@CallerParam() caller: Caller): VirtualMachineStreamTokenDto {
    return this.stream.createSubscribeToken(caller);
  }
}
