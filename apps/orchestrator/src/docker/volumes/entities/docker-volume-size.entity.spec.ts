import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../../database/migrations';
import { DockerVolumeSize } from './docker-volume-size.entity';

describe('DockerVolumeSize', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-volume-sizes-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('matches the table its migration creates', async () => {
    const db = await new DataSource({
      type: 'better-sqlite3',
      database: join(directory, 'entities.sqlite'),
      migrations: orchestratorMigrations,
      migrationsRun: true,
      entities: [DockerVolumeSize],
    }).initialize();
    try {
      const pending = await db.driver.createSchemaBuilder().log();
      expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});
