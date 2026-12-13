import { DatabaseSync } from 'node:sqlite'
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { runWebMigrations, type WebDatabaseDriver, type WebSchemaPlan } from './runner'

const drivers: Array<[string, () => WebDatabaseDriver & { close(): void }]> = [
  ['better-sqlite3', () => new Database(':memory:')],
  ['node:sqlite', () => new DatabaseSync(':memory:')]
]

const userVersion = (db: WebDatabaseDriver) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
const tableNames = (db: WebDatabaseDriver) =>
  (
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string }>
  ).map(row => row.name)

const plan: WebSchemaPlan = {
  version: 3,
  freshSchema: 'CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT, pinned INTEGER NOT NULL DEFAULT 0, tag TEXT);',
  migrations: [
    { version: 2, up: db => db.exec('ALTER TABLE notes ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0') },
    { version: 3, up: db => db.exec('ALTER TABLE notes ADD COLUMN tag TEXT') }
  ]
}

const createVersionOne = (db: WebDatabaseDriver) => {
  db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES ('kept');")
  db.exec('PRAGMA user_version = 1')
}

describe.each(drivers)('web migrations with %s', (_name, open) => {
  it('creates the fresh schema in an empty database', () => {
    const db = open()
    expect(runWebMigrations(db, plan)).toEqual({ schemaVersionBefore: 0, schemaVersionAfter: 3 })
    expect(userVersion(db)).toBe(3)
    expect(tableNames(db)).toEqual(['notes'])
    db.close()
  })

  it('steps an older database forward and keeps its rows', () => {
    const db = open()
    createVersionOne(db)
    expect(runWebMigrations(db, plan)).toEqual({ schemaVersionBefore: 1, schemaVersionAfter: 3 })
    expect(userVersion(db)).toBe(3)
    expect(db.prepare('SELECT body, pinned, tag FROM notes').all()).toEqual([
      expect.objectContaining({ body: 'kept', pinned: 0, tag: null })
    ])
    db.close()
  })

  it('commits each step on its own, so a failed step keeps the earlier ones', () => {
    const db = open()
    createVersionOne(db)
    const failing: WebSchemaPlan = {
      ...plan,
      migrations: [
        plan.migrations[0],
        {
          version: 3,
          up: target => {
            target.exec('ALTER TABLE notes ADD COLUMN tag TEXT')
            throw new Error('step failed')
          }
        }
      ]
    }
    expect(() => runWebMigrations(db, failing)).toThrow('step failed')
    expect(userVersion(db)).toBe(2)
    const columns = (db.prepare('SELECT name FROM pragma_table_info(?)').all('notes') as Array<{ name: string }>).map(
      column => column.name
    )
    expect(columns).toEqual(['id', 'body', 'pinned'])
    expect(runWebMigrations(db, plan)).toEqual({ schemaVersionBefore: 2, schemaVersionAfter: 3 })
    db.close()
  })

  it('leaves a current database alone', () => {
    const db = open()
    runWebMigrations(db, plan)
    expect(runWebMigrations(db, plan)).toEqual({ schemaVersionBefore: 3, schemaVersionAfter: 3 })
    db.close()
  })

  it('refuses a database from a newer release without changing it', () => {
    const db = open()
    db.exec('CREATE TABLE future (id INTEGER); PRAGMA user_version = 4')
    expect(() => runWebMigrations(db, plan)).toThrow(
      expect.objectContaining({ reason: 'newer', version: 4, message: expect.stringMatching(/newer Rebroid release/) })
    )
    expect(userVersion(db)).toBe(4)
    db.close()
  })

  it('refuses a database it has no upgrade path for', () => {
    const db = open()
    db.exec('CREATE TABLE notes (id INTEGER); PRAGMA user_version = 0')
    expect(() => runWebMigrations(db, plan)).toThrow(expect.objectContaining({ reason: 'unsupported', version: 0 }))
    const older = open()
    createVersionOne(older)
    expect(() => runWebMigrations(older, { ...plan, migrations: plan.migrations.slice(1) })).toThrow(
      expect.objectContaining({ reason: 'unsupported', version: 1 })
    )
    expect(userVersion(older)).toBe(1)
    db.close()
    older.close()
  })
})
