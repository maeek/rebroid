import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import 'server-only'
import { migrateWebDatabase } from './migrations/web-migrations'

let database: Database.Database | undefined

export const webDatabasePath = () =>
  process.env.WEB_DATABASE_PATH || join(/*turbopackIgnore: true*/ process.cwd(), 'data', 'web.sqlite')

export const getDatabase = () => {
  const path = webDatabasePath()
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
  database = client
  return client
}

export const resetDatabaseForTests = () => {
  database?.close()
  database = undefined
}
