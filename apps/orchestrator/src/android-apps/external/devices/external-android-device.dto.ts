import { applyDecorators } from '@nestjs/common';
import {
  ApiBody,
  ApiExtraModels,
  getSchemaPath,
  type ApiBodyOptions,
} from '@nestjs/swagger';
import type { ExternalDevice } from '@rebroid/core/contracts/external-devices';
import type { z } from 'zod';
import { extraModelsOf } from '../../../common/zod-to-openapi';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { isTrustedExternalDevice } from './external-device-trust';

/** Describes a body that its handler checks itself. The schema needs an id. */
export const ApiCheckedBody = (
  schema: z.ZodType,
  options?: Pick<ApiBodyOptions, 'required'>,
) =>
  applyDecorators(
    ApiExtraModels(...extraModelsOf(schema)),
    ApiBody({
      ...options,
      schema: { $ref: getSchemaPath(schema.meta()?.id ?? '') },
    }),
  );

export const ExternalAndroidDeviceDto = {
  fromEntity(device: ExternalAndroidDevice): ExternalDevice {
    const remembered = isTrustedExternalDevice(device);
    return {
      kind: 'external',
      id: device.id,
      name: device.name,
      ownerUserId: device.ownerUserId,
      transport: device.transport,
      connection: device.connection,
      createdAt: device.createdAt.toISOString(),
      remembered,
      rememberedUntil:
        remembered && device.trustExpiresAt
          ? device.trustExpiresAt.toISOString()
          : null,
      unattendedConnect: remembered && device.unattendedConnect,
    };
  },
};
