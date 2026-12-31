import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { imageBuildRecipeSchema } from '@rebroid/core/contracts/container-images';
import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm';
import { ContainerImageBuildContextFile } from '../entities/container-image-build-context-file.entity';
import { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import { ContainerImageBuildRecipe } from '../entities/container-image-build-recipe.entity';
import { presentBuildRecipe } from './container-image-presenter';
import { openTestDatabase } from '../../database/testing/open-test-database';

const definition = {
  targetImage: 'local/redroid-microg:14',
  baseImage: 'redroid/redroid:14.0.0-latest',
  dockerfile: 'FROM redroid/redroid:14.0.0-latest',
};

describe('container image presenter', () => {
  let database: DataSource;

  beforeAll(async () => {
    database = await openTestDatabase([
      ContainerImageBuildContextFile,
      ContainerImageBuildJob,
      ContainerImageBuildRecipe,
    ]);
  });

  afterAll(() => database.destroy());

  /** The entity as `save` returns it, and as a later request reads it. */
  const savedAndRead = async <Entity extends ObjectLiteral & { id: string }>(
    target: EntityTarget<Entity>,
    values: Partial<Entity>,
  ) => {
    const repository = database.getRepository(target);
    const saved = await repository.save(repository.create(values as Entity));
    const read = await repository
      .createQueryBuilder('entity')
      .where('entity.id = :id', { id: saved.id })
      .getOneOrFail();
    return [saved, read];
  };

  it('sends a recipe as its entity was sent', async () => {
    const recipes = await savedAndRead(ContainerImageBuildRecipe, {
      ...definition,
      name: 'Redroid 14 microG overlay',
      architecture: 'amd64',
    });
    for (const recipe of recipes) {
      const answer = presentBuildRecipe(recipe);
      expect(JSON.stringify(answer)).toBe(JSON.stringify(recipe));
      expect(imageBuildRecipeSchema.parse(answer)).toEqual(answer);
    }
  });
});
