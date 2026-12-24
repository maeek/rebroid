import { BadRequestException } from '@nestjs/common';
import {
  apkChoicesQuerySchema,
  apkLibraryMutationSchema,
  apkLookupQuerySchema,
  apkOwnerQuerySchema,
} from '@rebroid/core/contracts/apks';
import type { z } from 'zod';
import { validateRequest } from '../../common/testing/validate-request';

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

describe('requests about APKs', () => {
  it('names the ids of a library change when one is empty', async () => {
    for (const ids of [[''], ['package:com.example.app', ''], []])
      expect(
        await refusedFields(apkLibraryMutationSchema, {
          action: 'delete',
          ids,
        }),
      ).toEqual(['ids']);
  });

  it('names every refused field of a library change', async () => {
    expect(await refusedFields(apkLibraryMutationSchema, undefined)).toEqual([
      'action',
      'ids',
    ]);
    expect(
      await refusedFields(apkLibraryMutationSchema, {
        action: 'block',
        ids: ['package:com.example.app'],
        scope: 'owner',
        reason: 'a'.repeat(501),
        force: true,
      }),
    ).toEqual(['scope', 'reason', 'force']);
  });

  it('names an empty owner', async () => {
    for (const schema of [apkOwnerQuerySchema, apkChoicesQuerySchema])
      expect(await refusedFields(schema, { ownerUserId: '' }, 'query')).toEqual(
        ['ownerUserId'],
      );
    expect(await refusedFields(apkChoicesQuerySchema, {}, 'query')).toEqual([
      'ownerUserId',
    ]);
  });

  it('names a hash that is not one', async () => {
    expect(
      await refusedFields(apkLookupQuerySchema, { sha256: 'abc' }, 'query'),
    ).toEqual(['sha256']);
  });
});
