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
})
