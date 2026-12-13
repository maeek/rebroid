// Runs under Next, Vitest and plain Node (the restore CLI), so it imports only relative `.ts` files.

type SqlValue = null | number | bigint | string | Uint8Array

/** The part of `better-sqlite3` and `node:sqlite` that migrations use. */
export interface WebDatabaseDriver {
  exec(sql: string): unknown
  prepare(sql: string): {
    get(...params: SqlValue[]): unknown
    all(...params: SqlValue[]): unknown[]
    run(...params: SqlValue[]): unknown
  }
}

export interface WebMigration {
  /** The `user_version` this step produces. It runs on a database at `version - 1`. */
  version: number
  up(db: WebDatabaseDriver): void
}

export interface WebSchemaPlan {
  version: number
  /** Creates the current schema in an empty database. */
  freshSchema: string
  migrations: readonly WebMigration[]
}

export interface WebMigrationResult {
  schemaVersionBefore: number
  schemaVersionAfter: number
}

class WebSchemaVersionError extends Error {
  readonly reason: 'newer' | 'unsupported'
  readonly version: number

  constructor(reason: 'newer' | 'unsupported', version: number, supportedVersion: number) {
    super(
      reason === 'newer'
        ? `The web database has schema version ${version}, from a newer Rebroid release. ` +
            `This release supports schema version ${supportedVersion}. Update Rebroid to use this database.`
        : `Unsupported web database schema version ${version}. ` +
            'Stop Rebroid and run "pnpm reset:all-state -- --execute".'
    )
    this.name = 'WebSchemaVersionError'
    this.reason = reason
    this.version = version
  }
}

const readVersion = (db: WebDatabaseDriver) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version

const applicationTableCount = (db: WebDatabaseDriver) =>
  (
    db
      .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .get() as { count: number }
  ).count

const setVersion = (db: WebDatabaseDriver, version: number) => {
  if (!Number.isSafeInteger(version) || version < 1) throw new Error(`Invalid web schema version ${version}.`)
  db.exec(`PRAGMA user_version = ${version}`)
}

/** Applies the next step inside an open write transaction. Returns false once the database is current. */
const applyNextStep = (db: WebDatabaseDriver, plan: WebSchemaPlan) => {
  const version = readVersion(db)
  if (version === plan.version) return false
  if (version > plan.version) throw new WebSchemaVersionError('newer', version, plan.version)
  if (version === 0 && applicationTableCount(db) === 0) {
    db.exec(plan.freshSchema)
    setVersion(db, plan.version)
    return true
  }
  const step = version > 0 ? plan.migrations.find(migration => migration.version === version + 1) : undefined
  if (!step) throw new WebSchemaVersionError('unsupported', version, plan.version)
  step.up(db)
  setVersion(db, step.version)
  return true
}

/** Brings a web database to `plan.version`, one write transaction per step. */
export const runWebMigrations = (db: WebDatabaseDriver, plan: WebSchemaPlan): WebMigrationResult => {
  const schemaVersionBefore = readVersion(db)
  for (;;) {
    db.exec('BEGIN IMMEDIATE')
    let applied: boolean
    try {
      applied = applyNextStep(db, plan)
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // SQLite already rolled back after some errors; report the original one.
      }
      throw error
    }
    if (!applied) return { schemaVersionBefore, schemaVersionAfter: plan.version }
  }
}
