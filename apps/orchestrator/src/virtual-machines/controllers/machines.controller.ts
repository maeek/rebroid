import { Body, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import {
  type MachineMetrics,
  metricRangeQuerySchema,
  type MetricRangeQuery,
} from '@rebroid/core/contracts/metrics';
import {
  type MachineDetailResponse,
  type MachineList,
  type MachineXmlResponse,
} from '@rebroid/core/virtual-machines/machines';
import {
  type AssignMachineOwner,
  assignMachineOwnerSchema,
  type MachineAnnotation,
  type UpdateMachineMetadata,
  updateMachineMetadataSchema,
} from '@rebroid/core/virtual-machines/metadata';
import {
  type MachineStatsResponse,
  type PulsesRequest,
  pulsesRequestSchema,
  type PulsesResponse,
} from '@rebroid/core/virtual-machines/stats';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { machineAnnotationDto } from '../dto/machine-metadata.dto';
import { machineStatsDto } from '../dto/machine-stats.dto';
import { PulseHistoryService } from '../pulses/pulse-history.service';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineDetailDto, machineSummaryDto } from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { MachineMetricsService } from '../metrics/machine-metrics.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/**
 * Reads of machines, scoped to the caller the BFF names in its headers. Their
 * changes go out on the live stream, a raw route.
 */
@VirtualMachinesController('virtual-machines')
export class MachinesController {
  constructor(
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    private readonly pulseHistory: PulseHistoryService,
    private readonly usage: MachineMetricsService,
  ) {}

  @Get('machines')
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

  /**
   * A machine with its disks, interfaces and graphics, read from the host. Not
   * found when the machine is outside the caller’s scope.
   */
  @Get('hosts/:hostId/machines/:uuid')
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

  /**
   * A machine’s XML without secrets such as console passwords, read from the
   * host.
   */
  @Get('hosts/:hostId/machines/:uuid/xml')
  async xml(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineXmlResponse> {
    const { host, xml } = await this.model.getMachineXml(caller, ref);
    return { host: hostReadStatusDto(host), xml };
  }

  /**
   * One sample of a machine’s live statistics (CPU time, memory, disk and
   * network counters) from libvirt. The stats are null while the machine is not
   * running.
   */
  @Get('hosts/:hostId/machines/:uuid/stats')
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

  /** What a machine used before, also while it is not running. */
  @Get('hosts/:hostId/machines/:uuid/metrics')
  metrics(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Query({ schema: metricRangeQuerySchema }) { range }: MetricRangeQuery,
  ): Promise<MachineMetrics> {
    return this.usage.metrics(caller, ref, range);
  }

  /**
   * The last two minutes of CPU and memory of up to 60 machines and 20 hosts,
   * from samples Rebroid keeps while they are watched. Reading never calls
   * libvirt itself, except the first read of a host. Leaves out machines the
   * caller may not see, and hosts unless the caller sees every machine.
   */
  @Post('pulses')
  @HttpCode(200)
  pulses(
    @CallerParam() caller: Caller,
    @Body({ schema: pulsesRequestSchema }) body: PulsesRequest,
  ): Promise<PulsesResponse> {
    return this.pulseHistory.read(caller, body);
  }

  /**
   * Replaces a machine’s tags and note. For its owner or `all`; the machine
   * must be in a connected host’s snapshot.
   */
  @Put('hosts/:hostId/machines/:uuid/metadata')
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

  /**
   * Assigns, transfers or removes a machine’s owner. Only for `all`; the
   * machine must be in a connected host’s snapshot.
   */
  @Put('hosts/:hostId/machines/:uuid/owner')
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
