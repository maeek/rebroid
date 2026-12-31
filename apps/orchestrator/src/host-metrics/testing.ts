import { AddMetricSamples1800000037000 } from '../database/migrations/1800000037000-add-metric-samples';
import { AddMachineMetricSamples1800000045000 } from '../database/migrations/1800000045000-add-machine-metric-samples';
import { SerializedSqliteDataSource } from '../database/serialized-sqlite-data-source';

/** A database that holds only the tables of the metrics. */
export const openMetricDatabase = async () => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
  }).initialize();
  const runner = db.createQueryRunner();
  await new AddMetricSamples1800000037000().up(runner);
  await new AddMachineMetricSamples1800000045000().up(runner);
  await runner.release();
  return db;
};
