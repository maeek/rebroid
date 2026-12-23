import { BadRequestException } from '@nestjs/common';
import {
  createManagedAndroidDeviceSchema,
  listAndroidDeviceSummariesQuerySchema,
  updateAndroidDeviceEgressRouteSchema,
  updateAndroidDeviceNetworkPolicySchema,
  updateAndroidDeviceSchema,
} from '@rebroid/core/contracts/android-devices';
import type { z } from 'zod';
import { validateRequest } from '../../../common/testing/validate-request';

const refusedFields = async (
  schema: z.ZodType,
  value: unknown,
  type?: 'body' | 'query',
) => {
  const error = await validateRequest(schema, value, type).catch(
    (caught: unknown) => caught,
  );
  if (!(error instanceof BadRequestException)) throw new Error('Not refused.');
  return (error.getResponse() as { fields: string[] }).fields;
};

describe('requests about managed devices', () => {
  it.each([
    ['an egress route without a gateway', {}],
    ['a gateway id with a dot', { gatewayId: 'gateway.nl' }],
    ['an empty gateway id', { gatewayId: '' }],
  ])('refuses %s', async (_, body) => {
    expect(
      await refusedFields(updateAndroidDeviceEgressRouteSchema, body),
    ).toEqual(['gatewayId']);
  });

  it('refuses allowed ranges as one text', async () => {
    expect(
      await refusedFields(updateAndroidDeviceNetworkPolicySchema, {
        networkPolicyAllowCidrs: '10.0.0.0/8,192.168.0.0/16',
      }),
    ).toEqual(['networkPolicyAllowCidrs']);
  });

  it('names a field it does not know', async () => {
    expect(
      await refusedFields(updateAndroidDeviceSchema, {
        name: 'Pixel',
        runtimeKind: 'redroid',
      }),
    ).toEqual(['runtimeKind']);
    expect(
      await refusedFields(
        listAndroidDeviceSummariesQuerySchema,
        { owner: 'user-1' },
        'query',
      ),
    ).toEqual(['owner']);
  });

  it('names every refused field of a new device', async () => {
    expect(
      await refusedFields(createManagedAndroidDeviceSchema, {
        kind: 'managed',
        name: 'A',
        memoryLimitMb: 32,
        uploadedApkId: 'apk',
      }),
    ).toEqual(['name', 'memoryLimitMb', 'uploadedApkId']);
  });
});
