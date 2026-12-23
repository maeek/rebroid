import { BadRequestException } from '@nestjs/common';
import {
  createRuntimeDirectorySchema,
  renameRuntimeFileSchema,
  runtimeFilesQuerySchema,
  runtimeFileUploadQuerySchema,
} from '@rebroid/core/contracts/android-runtime';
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

describe('requests about the files of a running device', () => {
  it('names every refused field', async () => {
    expect(
      await refusedFields(createRuntimeDirectorySchema, {
        parentPath: '/sdcard',
        name: '..',
      }),
    ).toEqual(['parentPath', 'name']);
    expect(
      await refusedFields(renameRuntimeFileSchema, { path: '/data/a' }),
    ).toEqual(['name']);
  });

  it('refuses a query key it does not know', async () => {
    expect(
      await refusedFields(
        runtimeFilesQuerySchema,
        { path: '/data', overwrite: 'true' },
        'query',
      ),
    ).toEqual(['overwrite']);
    expect(
      await refusedFields(
        runtimeFileUploadQuerySchema,
        { overwrite: 'yes', scope: 'all' },
        'query',
      ),
    ).toEqual(['overwrite', 'scope']);
  });
});
