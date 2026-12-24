import { Body, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import {
  type MachineRdpCertificate,
  machineRdpCertificateSchema,
  type MachineRdpInfo,
  machineRdpInfoSchema,
  type RdpAddress,
  rdpAddressSchema,
  type TrustRdpCertificate,
  trustRdpCertificateSchema,
  type UpdateRdpAddress,
  updateRdpAddressSchema,
} from '@rebroid/core/virtual-machines/console';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { RdpAccessService } from '../console/rdp/rdp-access.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Remote Desktop of a machine's guest: whether it can open, and which server it is. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/console/rdp',
)
export class VmConsoleRdpController {
  constructor(private readonly rdp: RdpAccessService) {}

  @Get()
  @ApiOperation({
    summary:
      'Reads whether Remote Desktop of the machine’s guest can open: its addresses and the trusted certificate. It does not connect to the guest. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: machineRdpInfoSchema })
  info(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineRdpInfo> {
    return this.rdp.info(caller, ref);
  }

  @Put('certificate')
  @ApiOperation({
    summary:
      'Trusts another certificate of the guest’s RDP server from now on. Takes only the one the guest offered last, within 10 minutes: 409 `rdp_certificate_not_offered` otherwise. For the machine’s owner or `all`; not found outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: machineRdpCertificateSchema })
  trustCertificate(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: trustRdpCertificateSchema }) dto: TrustRdpCertificate,
  ): Promise<MachineRdpCertificate> {
    return this.rdp.trustCertificate(caller, ref, dto.fingerprint);
  }

  @Put('address')
  @ApiOperation({
    summary:
      'Sets the IP address of the machine’s guest, or with null uses the addresses its host finds. For `all` only; the trusted certificate stays. 400 for a name or an address that cannot be a guest’s.',
  })
  @ApiOkResponse({ standardSchema: rdpAddressSchema })
  async putAddress(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: updateRdpAddressSchema }) dto: UpdateRdpAddress,
  ): Promise<RdpAddress> {
    return { address: await this.rdp.setAddress(caller, ref, dto.address) };
  }
}
