import { BadRequestException } from '@nestjs/common';
import {
  createImageBuildRecipeSchema,
  imageBuildContextUploadQuerySchema,
  latestImageBuildQuerySchema,
  pullImageSchema,
  startGappsBuildSchema,
  startImageBuildSchema,
} from '@rebroid/core/contracts/container-images';
import type { z } from 'zod';
import { validateRequest } from '../common/testing/validate-request';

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

const recipe = {
  name: 'Overlay',
  targetImage: 'local/redroid-microg:14',
  baseImage: 'redroid/redroid:14.0.0-latest',
  dockerfile: 'FROM redroid/redroid:14.0.0-latest',
};

describe('requests about container images', () => {
  it('names every refused field of a recipe', async () => {
    expect(
      await refusedFields(createImageBuildRecipeSchema, {
        ...recipe,
        name: 'a',
        gmsMode: 'all',
        contextFileIds: ['apks/microg.apk'],
      }),
    ).toEqual(['name', 'gmsMode', 'contextFileIds']);
    expect(
      await refusedFields(createImageBuildRecipeSchema, undefined),
    ).toEqual(['name', 'targetImage', 'baseImage', 'dockerfile']);
  });

  it('takes the id of a recipe only to start a build', async () => {
    const recipeId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
    await expect(
      validateRequest(startImageBuildSchema, { ...recipe, recipeId }),
    ).resolves.toEqual({ ...recipe, recipeId });
    expect(
      await refusedFields(createImageBuildRecipeSchema, {
        ...recipe,
        recipeId,
      }),
    ).toEqual(['recipeId']);
  });

  it('refuses an upload by its context path', async () => {
    for (const query of [
      {},
      { contextPath: '' },
      { contextPath: 'a'.repeat(241) },
    ])
      expect(
        await refusedFields(imageBuildContextUploadQuerySchema, query, 'query'),
      ).toEqual(['contextPath']);
  });

  it('names the refused field of the other requests', async () => {
    expect(await refusedFields(pullImageSchema, { image: 'a' })).toEqual([
      'image',
    ]);
    expect(
      await refusedFields(startGappsBuildSchema, {
        androidVersion: '12',
        targetImage: 'local/gapps 12',
      }),
    ).toEqual(['androidVersion', 'targetImage']);
    expect(
      await refusedFields(
        latestImageBuildQuerySchema,
        { buildKind: 'gapps' },
        'query',
      ),
    ).toEqual(['buildKind']);
  });
});
