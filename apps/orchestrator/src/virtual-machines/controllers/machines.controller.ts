import { Body, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import {
  type MachineDetailResponse,
  machineDetailResponseSchema,
  type MachineList,
  machineListSchema,
  type MachineXmlResponse,
  machineXmlResponseSchema,
} from '@rebroid/core/virtual-machines/machines';
import {
  type AssignMachineOwner,
  assignMachineOwnerSchema,
  type MachineAnnotation,
  machineAnnotationSchema,
  type UpdateMachineMetadata,
  updateMachineMetadataSchema,
} from '@rebroid/core/virtual-machines/metadata';
import {
  type MachineStatsResponse,
  machineStatsResponseSchema,
  type PulsesRequest,
  pulsesRequestSchema,
  type PulsesResponse,
  pulsesResponseSchema,
} from '@rebroid/core/virtual-machines/stats';
import { machineStreamEventSchema } from '@rebroid/core/virtual-machines/stream';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { extraModelsOf } from '../../common/zod-to-openapi';
import { machineAnnotationDto } from '../dto/machine-metadata.dto';
import { machineStatsDto } from '../dto/machine-stats.dto';
import { PulseHistoryService } from '../pulses/pulse-history.service';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineDetailDto, machineSummaryDto } from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/**
 * Reads of machines, scoped to the caller the BFF names in its headers. The live
 * stream is a raw route, so the event that carries their changes is documented here.
 */
@VirtualMachinesController('virtual-machines')
@ApiExtraModels(...extraModelsOf(machineStreamEventSchema))
export class MachinesController {
  constructor(
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    private readonly pulseHistory: PulseHistoryService,
  ) {}

  @Get('machines')
  @ApiOperation({
    summary:
      'The caller’s machines on every host, with each host’s availability and freshness.',
  })
  @ApiOkResponse({ standardSchema: machineListSchema })
  list(@CallerParam() caller: Caller): MachineList {
    const { hosts, machines } = this.model.listMachines(caller);
    return {
      hosts: hosts.map(hostReadStatusDto),
      machines: machines.map((machine) =>
        machineSummaryDto(
          machine,
          this.model.annotationOf({
            hostId: machine.hostId,
            uuid: machine.uuid,
          }),
        ),
      ),
    };
  }

  @Get('hosts/:hostId/machines/:uuid')
  @ApiOperation({
    summary:
      'A machine with its disks, interfaces and graphics, read from the host. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: machineDetailResponseSchema })
  async get(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineDetailResponse> {
    const { host, machine } = await this.model.getMachine(caller, ref);
    return {
      host: hostReadStatusDto(host),
      machine: machineDetailDto(machine, this.model.annotationOf(ref)),
    };
  }

  @Get('hosts/:hostId/machines/:uuid/xml')
  @ApiOperation({
    summary:
      'A machine’s XML without secrets such as console passwords, read from the host.',
  })
  @ApiOkResponse({ standardSchema: machineXmlResponseSchema })
  async xml(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineXmlResponse> {
    const { host, xml } = await this.model.getMachineXml(caller, ref);
    return { host: hostReadStatusDto(host), xml };
  }

  @Get('hosts/:hostId/machines/:uuid/stats')
  @ApiOperation({
    summary:
      'One sample of a machine’s live statistics (CPU time, memory, disk and network counters) from libvirt. The stats are null while the machine is not running.',
  })
  @ApiOkResponse({ standardSchema: machineStatsResponseSchema })
  async stats(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineStatsResponse> {
    const { host, stats } = await this.model.getMachineStats(caller, ref);
    this.pulseHistory.recordMachine(ref.hostId, ref.uuid, stats);
    return {
      host: hostReadStatusDto(host),
      stats: stats ? machineStatsDto(stats) : null,
    };
  }

  @Post('pulses')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The last two minutes of CPU and memory of up to 60 machines and 20 hosts, from samples Rebroid keeps while they are watched. Reading never calls libvirt itself, except the first read of a host. Leaves out machines the caller may not see, and hosts unless the caller sees every machine.',
  })
  @ApiOkResponse({ standardSchema: pulsesResponseSchema })
  pulses(
    @CallerParam() caller: Caller,
    @Body({ schema: pulsesRequestSchema }) body: PulsesRequest,
  ): Promise<PulsesResponse> {
    return this.pulseHistory.read(caller, body);
  }

  @Put('hosts/:hostId/machines/:uuid/metadata')
  @ApiOperation({
    summary:
      'Replaces a machine’s tags and note. For its owner or `all`; the machine must be in a connected host’s snapshot.',
  })
  @ApiOkResponse({ standardSchema: machineAnnotationSchema })
  async putMetadata(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: updateMachineMetadataSchema }) dto: UpdateMachineMetadata,
  ): Promise<MachineAnnotation> {
    return machineAnnotationDto(
      ref.hostId,
      ref.uuid,
      await this.metadata.updateMetadata(caller, ref, dto),
    );
  }

  @Put('hosts/:hostId/machines/:uuid/owner')
  @ApiOperation({
    summary:
      'Assigns, transfers or removes a machine’s owner. Only for `all`; the machine must be in a connected host’s snapshot.',
  })
  @ApiOkResponse({ standardSchema: machineAnnotationSchema })
  async putOwner(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: assignMachineOwnerSchema }) dto: AssignMachineOwner,
  ): Promise<MachineAnnotation> {
    return machineAnnotationDto(
      ref.hostId,
      ref.uuid,
      await this.metadata.assignOwner(caller, ref, dto.ownerUserId),
    );
  }
}
