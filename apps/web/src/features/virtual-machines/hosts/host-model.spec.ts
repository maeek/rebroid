import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { connectedState, sshHost } from './host-fixtures'
import { authorizedKeysCommand, connectStages } from './host-model'

const line =
  'restrict,port-forwarding,from="10.0.0.5",command="virt-ssh-helper qemu:///system" ssh-ed25519 AAAA rebroid-lab'

describe('authorizedKeysCommand', () => {
  it('creates the directory and file with the right permissions and adds the line once', () => {
    const home = mkdtempSync(join(tmpdir(), 'rebroid-ak-'))
    const run = () => execFileSync('sh', ['-c', authorizedKeysCommand(line)], { env: { ...process.env, HOME: home } })
    run()
    run()
    expect(readFileSync(join(home, '.ssh', 'authorized_keys'), 'utf8')).toBe(`${line}\n`)
    const mode = (path: string) => execFileSync('sh', ['-c', `ls -ld ${path}`], { encoding: 'utf8' }).slice(0, 10)
    expect(mode(join(home, '.ssh'))).toBe('drwx------')
    expect(mode(join(home, '.ssh', 'authorized_keys'))).toBe('-rw-------')
  })

  it('quotes a single quote so the line stays one argument', () => {
    expect(authorizedKeysCommand("a'b")).toContain(`'a'\\''b'`)
  })
})

describe('connectStages', () => {
  const statuses = (host: ReturnType<typeof sshHost>) => connectStages(host).map(stage => stage.status)

  it('marks every stage done for a connected host', () => {
    expect(statuses(sshHost('a', connectedState))).toEqual(['done', 'done', 'done', 'done'])
  })

  it('stops at the stage the failure belongs to', () => {
    const failed = (code: string) =>
      statuses(sshHost('a', { state: 'unreachable', reason: { code, message: 'x' } } as never))
    expect(failed('connect-timeout')).toEqual(['failed', 'pending', 'pending', 'pending'])
    expect(failed('authentication-failed')).toEqual(['done', 'done', 'failed', 'pending'])
    expect(failed('protocol-error')).toEqual(['done', 'done', 'done', 'failed'])
  })
})
