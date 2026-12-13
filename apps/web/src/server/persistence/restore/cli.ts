// Web restore CLI, run by the orchestrator's restore with plain Node (no build step, no npm packages):
//   node cli.ts supported-version
//   node cli.ts prepare <stagedDbPath> --backup-file <name> --backup-created-at <iso> [--actor-label <label>]
//   node cli.ts inspect <dbPath>
// It prints one JSON object on stdout. On failure it prints a message on stderr and exits non-zero.
import { statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { webSchemaVersion } from '../schema.ts'
import { inspectWebDatabase, prepareStagedWebDatabase } from './staged-preparer.ts'

class UsageError extends Error {}

const usage =
  'Usage: cli.ts supported-version | prepare <stagedDbPath> --backup-file <name> --backup-created-at <iso> ' +
  '[--actor-label <label>] | inspect <dbPath>'

const parse = (args: string[]) => {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        'backup-file': { type: 'string' },
        'backup-created-at': { type: 'string' },
        'actor-label': { type: 'string' }
      }
    })
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error))
  }
}

/** Opening a missing path would create an empty database, so require an existing file first. */
const openExisting = (path: string | undefined, options: { readOnly: boolean }) => {
  if (!path) throw new UsageError('A database path is required.')
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error(`No database file at ${path}.`)
  return new DatabaseSync(path, { readOnly: options.readOnly })
}

const withDatabase = <T>(db: DatabaseSync, operation: (db: DatabaseSync) => T) => {
  try {
    return operation(db)
  } finally {
    db.close()
  }
}

const run = (args: string[]): unknown => {
  const { positionals, values } = parse(args)
  const [command, path, ...extra] = positionals
  if (extra.length > 0) throw new UsageError(`Unexpected arguments: ${extra.join(' ')}`)

  switch (command) {
    case 'supported-version':
      if (path !== undefined) throw new UsageError(`Unexpected argument: ${path}`)
      return { webSchemaVersion }
    case 'prepare': {
      const backupFileName = values['backup-file']?.trim()
      const backupCreatedAt = values['backup-created-at']?.trim()
      if (!backupFileName) throw new UsageError('--backup-file is required.')
      if (!backupCreatedAt || Number.isNaN(Date.parse(backupCreatedAt))) {
        throw new UsageError('--backup-created-at must be an ISO date.')
      }
      return withDatabase(openExisting(path, { readOnly: false }), db => {
        // Leave one self-contained file, so the staged checksum covers the whole database.
        db.exec('PRAGMA journal_mode = DELETE')
        db.exec('PRAGMA foreign_keys = ON')
        return prepareStagedWebDatabase(db, { backupFileName, backupCreatedAt, actorLabel: values['actor-label'] })
      })
    }
    case 'inspect':
      return withDatabase(openExisting(path, { readOnly: true }), inspectWebDatabase)
    default:
      throw new UsageError(command ? `Unknown command: ${command}` : 'A command is required.')
  }
}

try {
  process.stdout.write(`${JSON.stringify(run(process.argv.slice(2)))}\n`)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(error instanceof UsageError ? `${message}\n${usage}\n` : `${message}\n`)
  process.exitCode = error instanceof UsageError ? 2 : 1
}
