import { webhookMethods } from '@rebroid/core/automation/webhook'
import 'server-only'
import { z } from 'zod'
import { publicOperations } from './registry'

/**
 * What the schemas of core say, without the names of their components. Each would become a reference that is relative to
 * its own schema, and nothing in this document answers to it.
 */
const withoutNames = z.registry<z.core.GlobalMeta>()
withoutNames.get = schema => {
  const meta = z.globalRegistry.get(schema)
  return meta && { ...meta, id: undefined }
}

function schemaFor(schema: z.ZodType, io: 'input' | 'output' = 'input') {
  const result = z.toJSONSchema(schema, { target: 'draft-2020-12', io, metadata: withoutNames })
  delete result.$schema
  return result
}
const besidesNote = ({ besides }: { besides?: readonly string[] }) =>
  besides && `The token also needs ${besides.map(scope => '`' + scope + '`').join(' or ')}.`

export function publicApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const op of publicOperations) {
    const parameters = Array.from(op.path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
      name,
      in: 'path',
      required: true,
      schema: { type: 'string' }
    }))
    const query = op.query && schemaFor(op.query)
    const path = '/api/public/v1' + op.path
    const operations = (paths[path] ??= {})
    operations[op.method.toLowerCase()] = {
      summary: op.summary,
      description: ['Required token scope: `' + op.scope + '`.', besidesNote(op), op.scopeNote, op.description]
        .filter(Boolean)
        .join(' '),
      tags: [op.scope.split(':')[0]],
      security: [{ personalToken: [] }],
      'x-required-scope': op.scope,
      parameters: [
        ...parameters,
        ...Object.entries(query?.properties ?? {}).map(([name, schema]) => ({
          name,
          in: 'query',
          required: query?.required?.includes(name) ?? false,
          schema
        })),
        ...(op.path === '/workflows/{id}/runs' && op.method === 'POST'
          ? [
              {
                name: 'Idempotency-Key',
                in: 'header',
                schema: { type: 'string', maxLength: 128 },
                description: 'Reuse within 24 hours to receive the original run ID.'
              }
            ]
          : [])
      ],
      ...(op.multipart && {
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: { type: 'object', properties: { apk: { type: 'string', format: 'binary' } }, required: ['apk'] }
            }
          }
        }
      }),
      ...(op.body && {
        requestBody: {
          required: !op.body.isOptional(),
          content: { 'application/json': { schema: schemaFor(op.body) } }
        }
      }),
      responses: {
        [op.status ?? 200]: {
          description: op.summary,
          ...(op.path === '/workflows/{id}/runs' &&
            op.method === 'POST' && {
              headers: {
                Location: {
                  description: 'Status URL for the accepted run',
                  schema: { type: 'string', format: 'uri-reference' }
                }
              }
            }),
          content: { 'application/json': { schema: schemaFor(op.response, 'output') } }
        },
        default: { $ref: '#/components/responses/Error' }
      }
    }
  }
  const deliveryOperations = (paths['/hooks/{capability}'] = {} as Record<string, unknown>)
  for (const method of webhookMethods) {
    deliveryOperations[method.toLowerCase()] = {
      tags: ['webhooks'],
      summary: 'Deliver an event to subscribed workflows',
      security: [],
      description:
        'The secret URL authorizes delivery until expiration. The endpoint must allow this method. POST is the default. A request can start each subscribed workflow.',
      parameters: [
        { name: 'capability', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'Idempotency-Key', in: 'header', schema: { type: 'string' } }
      ],
      ...(method !== 'GET' && {
        requestBody: {
          required: false,
          content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } }
        }
      }),
      responses: {
        '405': {
          description: 'Method disabled for this webhook',
          headers: { Allow: { schema: { type: 'string' }, description: 'Methods accepted by this endpoint' } }
        },
        '404': { description: 'Webhook unavailable or expired' },
        '202': {
          description: 'Delivery recorded',
          content: {
            'application/json': {
              schema: { type: 'object', properties: { deliveryId: { type: 'string' } }, required: ['deliveryId'] }
            }
          }
        }
      }
    }
  }
  return {
    openapi: '3.1.1',
    info: {
      title: 'Rebroid public API',
      version: '1.0.0',
      description:
        'Use **Authorize** to enter a personal token from [Security](/account/security). Choose an operation, select **Try it out**, and execute it against this installation. Mutations change real resources.'
    },
    servers: [{ url: '/' }],
    paths,
    components: {
      securitySchemes: {
        personalToken: {
          type: 'http',
          scheme: 'bearer',
          description: 'Generate a personal API token under Account → Security.'
        }
      },
      responses: {
        Error: {
          description: 'Public error with request reference',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  error: {
                    type: 'object',
                    properties: { code: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' } }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
