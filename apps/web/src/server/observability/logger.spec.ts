import { afterEach, expect, it, vi } from 'vitest'
import { logger, setLogLevel } from './logger'

afterEach(() => {
  setLogLevel('info')
  vi.restoreAllMocks()
})

it('writes only messages at or above the current level', () => {
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  setLogLevel('warn')
  logger.info('device.started')
  // eslint-disable-next-line testing-library/no-debugging-utils -- the logger's debug level, not Testing Library
  logger.debug('request.completed')
  logger.warn('device.slow')
  expect(stdout).not.toHaveBeenCalled()
  expect(warn).toHaveBeenCalledTimes(1)

  setLogLevel('debug')
  // eslint-disable-next-line testing-library/no-debugging-utils -- the logger's debug level, not Testing Library
  logger.debug('request.completed', { token: 'secret' })
  expect(stdout).toHaveBeenCalledTimes(1)
  const entry = JSON.parse(String(stdout.mock.calls[0]?.[0])) as Record<string, unknown>
  expect(entry).toMatchObject({ level: 20, service: 'web', msg: 'request.completed', token: '[redacted]' })
  expect(entry.time).toEqual(expect.any(Number))
})

it('keeps the record fields over fields with the same name', () => {
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  logger.info('device.started', { level: 'spoofed', service: 'spoofed', msg: 'spoofed' })
  const entry = JSON.parse(String(stdout.mock.calls[0]?.[0])) as Record<string, unknown>
  expect(entry).toMatchObject({ level: 30, service: 'web', msg: 'device.started' })
})
