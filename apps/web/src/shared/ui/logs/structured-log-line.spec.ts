import { describe, expect, it } from 'vitest'
import { parseStructuredLogLine } from './structured-log-line'

describe('parseStructuredLogLine', () => {
  it('reads a Pino record with its service, level, message and remaining fields', () => {
    expect(
      parseStructuredLogLine(
        '{"level":20,"time":1797273194421,"pid":14,"hostname":"bf9b","service":"orchestrator","reqId":"r-1","req":{"method":"GET","url":"/api/v1/features"},"res":{"statusCode":200},"msg":"request completed"}'
      )
    ).toEqual({
      service: 'orchestrator',
      severity: 'debug',
      message: 'request completed',
      fields: 'reqId=r-1 req.method=GET req.url=/api/v1/features res.statusCode=200',
      time: new Date(1797273194421).toISOString()
    })
  })

  it('maps every Pino level and named levels', () => {
    const severity = (level: unknown) => parseStructuredLogLine(JSON.stringify({ level, msg: 'x' }))?.severity
    expect([10, 20, 30, 40, 50, 60, 70].map(severity)).toEqual([
      'trace',
      'debug',
      'info',
      'warn',
      'error',
      'fatal',
      'fatal'
    ])
    expect(severity('WARNING')).toBe('warn')
    expect(severity('unknown')).toBeUndefined()
  })

  it('quotes values that would not read back after the equals sign', () => {
    expect(
      parseStructuredLogLine(
        JSON.stringify({ level: 50, msg: 'failed', stack: 'Error: x\n    at y', ok: false, list: [1], empty: {} })
      )?.fields
    ).toBe('stack="Error: x\\n    at y" ok=false list=[1] empty={}')
  })

  it('leaves text and JSON that is not a log record alone', () => {
    expect(parseStructuredLogLine('plain text')).toBeUndefined()
    expect(parseStructuredLogLine('{ not json }')).toBeUndefined()
    expect(parseStructuredLogLine('[1, 2]')).toBeUndefined()
    expect(parseStructuredLogLine('{"status":"ok"}')).toBeUndefined()
  })
})
