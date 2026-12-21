import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import 'server-only'
import { migrateWebDatabase } from './migrations/web-migrations'

// Route handlers, Server Actions and each hot reload load separate copies of this module. The connection lives on
// globalThis so every copy shares one, instead of each opening its own that nothing closes.
const runtime = globalThis as typeof globalThis & { rebroidWebDatabase?: Database.Database }

export const webDatabasePath = () =>
  process.env.WEB_DATABASE_PATH || join(/*turbopackIgnore: true*/ process.cwd(), 'data', 'web.sqlite')

export const getDatabase = () => {
  const path = webDatabasePath()
  const database = runtime.rebroidWebDatabase
  if (database?.open && database.name === path) return database

  mkdirSync(dirname(path), { recursive: true })
  const client = new Database(path)
  try {
    client.pragma('journal_mode = WAL')
    client.pragma('foreign_keys = ON')
    migrateWebDatabase(client)
  } catch (error) {
    client.close()
    throw error
  }

  database?.close()
  runtime.rebroidWebDatabase = client
  return client
}

export const resetDatabaseForTests = () => {
  runtime.rebroidWebDatabase?.close()
  runtime.rebroidWebDatabase = undefined
}
