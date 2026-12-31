import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { HostId } from '@rebroid/libvirt-adapter/contracts';

/** libvirt writes UUIDs in lower case, and so do the read model and the queues, so one typed in capitals is lowered here. */
const hostObjectRef = (uuidParam: string) =>
  createParamDecorator((_data: unknown, context: ExecutionContext) => {
    const { params } = context
      .switchToHttp()
      .getRequest<{ params: Record<string, string> }>();
    return {
      hostId: params.hostId as HostId,
      uuid: params[uuidParam].toLowerCase(),
    };
  });

/** The machine that `:hostId` and `:uuid` in the path name. */
export const MachineRefParam = hostObjectRef('uuid');
/** The network that `:hostId` and `:uuid` in the path name. */
export const NetworkRefParam = hostObjectRef('uuid');
/** The storage pool that `:hostId` and `:poolUuid` in the path name. */
export const StoragePoolRefParam = hostObjectRef('poolUuid');
