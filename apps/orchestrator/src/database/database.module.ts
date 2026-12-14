import { Logger, Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InjectDataSource,
  TypeOrmModule,
  type TypeOrmModuleOptions,
} from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  WorkflowKeyringUnavailable,
  loadWorkflowKeyring,
} from './workflow-keyring';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { orchestratorMigrations } from './migrations';
import { SerializedSqliteDataSource } from './serialized-sqlite-data-source';
import { openOrchestratorDatabase } from './schema-compatibility';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      dataSourceFactory: async (options) => {
        if (options?.type !== 'better-sqlite3') {
          throw new Error('Orchestrator database requires better-sqlite3.');
        }
        return openOrchestratorDatabase(
          new SerializedSqliteDataSource(options),
        );
      },
      useFactory: (config: ConfigService): TypeOrmModuleOptions => {
        const database = config.getOrThrow<string>('app.databasePath');
        mkdirSync(dirname(database), { recursive: true });

        return {
          type: 'better-sqlite3',
          database,
          prepareDatabase: (connection) => {
            connection.pragma('journal_mode = WAL');
            connection.pragma('synchronous = NORMAL');
            connection.pragma('foreign_keys = ON');
            connection.pragma('busy_timeout = 5000');
          },
          autoLoadEntities: true,
          migrations: orchestratorMigrations,
          synchronize: false,
        };
      },
    }),
  ],
})
export class DatabaseModule implements OnModuleInit {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async onModuleInit() {
    try {
      await loadWorkflowKeyring(this.db.manager);
    } catch (error) {
      if (!(error instanceof WorkflowKeyringUnavailable)) throw error;
      Logger.warn(error.message, DatabaseModule.name);
    }
  }
}
