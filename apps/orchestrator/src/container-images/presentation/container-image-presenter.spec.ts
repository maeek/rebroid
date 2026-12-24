import {
  imageBuildContextFileSchema,
  imageBuildJobSchema,
  imageBuildRecipeSchema,
} from '@rebroid/core/contracts/container-images';
import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm';
import { orchestratorMigrations } from '../../database/migrations';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { ContainerImageBuildContextFile } from '../entities/container-image-build-context-file.entity';
import { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import { ContainerImageBuildRecipe } from '../entities/container-image-build-recipe.entity';
import { gappsBuilderFor } from '../gapps/registry';
import {
  presentBuildContextFile,
  presentBuildJob,
  presentBuildRecipe,
} from './container-image-presenter';

const definition = {
  targetImage: 'local/redroid-microg:14',
  baseImage: 'redroid/redroid:14.0.0-latest',
  dockerfile: 'FROM redroid/redroid:14.0.0-latest',
};

describe('container image presenter', () => {
  let database: DataSource;

  beforeAll(async () => {
    database = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [
        ContainerImageBuildContextFile,
        ContainerImageBuildJob,
        ContainerImageBuildRecipe,
      ],
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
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

  it('sends a context file as its entity was sent', async () => {
    const files = await savedAndRead(ContainerImageBuildContextFile, {
      originalName: 'microg.apk',
      contextPath: 'apks/microg.apk',
      storedPath: '/data/uploads/image-build-context/a.context',
      sizeBytes: 1_024,
      sha256: 'ab12',
    });
    for (const file of files) {
      const answer = presentBuildContextFile(file);
      expect(JSON.stringify(answer)).toBe(JSON.stringify(file));
      expect(imageBuildContextFileSchema.parse(answer)).toEqual(answer);
    }
  });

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

  it.each<[string, Partial<ContainerImageBuildJob>]>([
    ['queued build', {}],
    [
      'finished Google Play build',
      {
        buildKind: 'redroid_gapps_patch',
        status: 'succeeded',
        phase: 'complete',
        androidVersion: '14',
        workflow: gappsBuilderFor('14').preset.workflow,
        cacheState: 'built',
        validationResults: { payload: { packages: ['com.android.vending'] } },
        imageId: 'sha256:abc',
        startedAt: new Date('2026-12-01T10:00:00.000Z'),
        finishedAt: new Date('2026-12-01T10:20:30.400Z'),
      },
    ],
  ])('sends a %s as its entity was sent', async (_, values) => {
    const jobs = await savedAndRead(ContainerImageBuildJob, {
      ...definition,
      ...values,
    });
    for (const job of jobs) {
      const answer = presentBuildJob(job);
      expect(JSON.stringify(answer)).toBe(JSON.stringify(job));
      expect(imageBuildJobSchema.parse(answer)).toEqual(
        JSON.parse(JSON.stringify(answer)),
      );
    }
  });
});
