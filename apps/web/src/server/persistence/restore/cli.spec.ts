import { execFile } from 'node:child_process'
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { webSchemaVersion } from '../schema'

const cli = join(__dirname, 'cli.ts')
const fixture = join(__dirname, '../../../../test/fixtures/releases/v0.8.0/web.sqlite')

/** Runs the CLI the way the restore coordinator does: plain Node, no loaders or inherited options. */
const run = (...args: string[]) =>
  new Promise<{ code: number; stdout: string; stderr: string }>(resolve => {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, NODE_ENV: 'production' }
    execFile(process.execPath, [cli, ...args], { env }, (error, stdout, stderr) => {
      const code = typeof error?.code === 'number' ? error.code : 1
      resolve({ code: error ? code : 0, stdout, stderr })
    })
  })

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-web-restore-cli-'))
})

afterEach(() => rm(directory, { recursive: true, force: true }))

describe('web restore CLI', () => {
  it('prints the supported web schema version', async () => {
    const result = await run('supported-version')
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({ webSchemaVersion })
  })

  it('prepares a staged release database into one self-contained file and inspects it', async () => {
    const staged = join(directory, 'web.sqlite')
    await copyFile(fixture, staged)

    const prepared = await run(
      'prepare',
      staged,
      '--backup-file',
      'rebroid-backup-20261201T120000Z.zip',
      '--backup-created-at',
      '2026-12-01T12:00:00.000Z',
      '--actor-label',
      'admin'
    )

    expect(prepared.code).toBe(0)
    expect(JSON.parse(prepared.stdout)).toEqual({
      schemaVersionBefore: 9,
      schemaVersionAfter: webSchemaVersion,
      apiTokenCount: 2,
      userCount: 4
    })
    expect(await readdir(directory)).toEqual(['web.sqlite'])
    const db = new DatabaseSync(staged, { readOnly: true })
    expect(db.prepare("SELECT actor_label FROM audit_events WHERE action = 'backup.restored'").all()).toEqual([
      { actor_label: 'admin' }
    ])
    db.close()

    const inspected = await run('inspect', staged)
    expect(inspected.code).toBe(0)
    expect(JSON.parse(inspected.stdout)).toEqual({ schemaVersion: webSchemaVersion, userCount: 4 })
  })

  it('refuses a newer database with a message on stderr and nothing on stdout', async () => {
    const staged = join(directory, 'web.sqlite')
    const db = new DatabaseSync(staged)
    db.exec(`CREATE TABLE future_state (value TEXT); PRAGMA user_version = ${webSchemaVersion + 1};`)
    db.close()

    const result = await run(
      'prepare',
      staged,
      '--backup-file',
      'rebroid-backup-20261201T120000Z.zip',
      '--backup-created-at',
      '2026-12-01T12:00:00.000Z'
    )

    expect(result.code).not.toBe(0)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('newer Rebroid release')
  })

  it.each([
    [['prepare', 'missing.sqlite', '--backup-file', 'b.zip', '--backup-created-at', '2026-12-01T12:00:00.000Z']],
    [['prepare', 'web.sqlite', '--backup-created-at', '2026-12-01T12:00:00.000Z']],
    [['prepare', 'web.sqlite', '--backup-file', 'b.zip', '--backup-created-at', 'yesterday']],
    [['inspect']],
    [['restore']],
    [[]]
  ])('rejects invalid arguments %j without creating files', async args => {
    const result = await run(...args.map(arg => (arg.endsWith('.sqlite') ? join(directory, arg) : arg)))
    expect(result.code).not.toBe(0)
    expect(result.stdout).toBe('')
    expect(result.stderr).not.toBe('')
    expect(await readdir(directory)).toEqual([])
  })
})
