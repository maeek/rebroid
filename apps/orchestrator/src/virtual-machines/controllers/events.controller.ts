import { HttpCode, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOperation,
} from '@nestjs/swagger';
import {
  VirtualMachineStreamMessageDto,
  VirtualMachineStreamTokenDto,
} from '../dto/inventory-stream.dto';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { VirtualMachineEventStreamService } from '../stream/virtual-machine-event-stream.service';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Mints the token that opens the live stream. The WebSocket itself is a raw route, so its message is documented here. */
@VirtualMachinesController('virtual-machines/events')
@ApiExtraModels(VirtualMachineStreamMessageDto)
export class VirtualMachineEventsController {
  constructor(private readonly stream: VirtualMachineEventStreamService) {}

  @Post('token')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'A single-use token for the WebSocket at /api/v1/virtual-machines/events/ws, valid for the caller’s scope. The stream ends when the token’s lifetime does, unless a new token renews it.',
  })
  @ApiCreatedResponse({ type: VirtualMachineStreamTokenDto })
  createToken(@CallerParam() caller: Caller): VirtualMachineStreamTokenDto {
    return this.stream.createSubscribeToken(caller);
  }
}
