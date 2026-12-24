import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type OpenApiOperation = {
  requestBody?: unknown;
  parameters?: unknown;
  responses?: unknown;
};

type OpenApiDocument = {
  paths: Record<string, Partial<Record<string, OpenApiOperation>>>;
  components: { schemas: Record<string, unknown> };
};

const document = JSON.parse(
  readFileSync(
    resolve(
      __dirname,
      '../../../../packages/orchestrator-contracts/openapi.json',
    ),
    'utf8',
  ),
) as OpenApiDocument;

const expectNoRequestBody = (path: string, method: string) => {
  const operation = document.paths[path]?.[method];
  expect(operation).toBeDefined();
  expect(operation?.requestBody).toBeUndefined();
};

describe('orchestrator OpenAPI domain contract', () => {
  it('documents the nullable Docker socket path in diagnostics', () => {
    expect(
      document.paths['/api/v1/metrics/docker']?.get?.responses,
    ).toMatchObject({
      200: {
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/DockerMetricsSnapshotDto' },
          },
        },
      },
    });
    expect(document.components.schemas.DockerMetricsSnapshotDto).toMatchObject({
      properties: { socketPath: { type: 'string', nullable: true } },
      required: expect.arrayContaining(['socketPath']),
    });
  });

  it('does not document request bodies for bodyless mutations', () => {
    expectNoRequestBody('/api/v1/devices/{id}/lifecycle/stop', 'post');
    expectNoRequestBody('/api/v1/devices/{id}/runtime/screenshot', 'post');
    expectNoRequestBody('/api/v1/network-policies/reconcile', 'post');
    expectNoRequestBody(
      '/api/v1/platform/docker/hosts/{hostId}/networks/{id}',
      'delete',
    );
    expectNoRequestBody(
      '/api/v1/platform/docker/hosts/{hostId}/images/{id}',
      'delete',
    );
    expectNoRequestBody(
      '/api/v1/platform/display-sidecar/sessions/{id}',
      'delete',
    );
    expectNoRequestBody('/api/v1/backups/jobs/{id}/cancel', 'post');
    expectNoRequestBody('/api/v1/backups/files/{fileName}', 'delete');
    expectNoRequestBody('/api/v1/backups/restore/result/dismiss', 'post');
  });

  it('exposes a bodyless runtime recreation command with a conflict response', () => {
    const path = '/api/v1/devices/{id}/lifecycle/recreate';
    expectNoRequestBody(path, 'post');
    expect(document.paths[path]?.post?.responses).toMatchObject({
      200: {
        content: {
          'application/json': {
            schema: {
              $ref: '#/components/schemas/ApplicationCommandResultDto',
            },
          },
        },
      },
      409: { description: expect.any(String) },
    });
  });

  it.each([
    '/api/v1/devices',
    '/api/v1/devices/{id}/clone',
    '/api/v1/devices/{id}/lifecycle/start',
    '/api/v1/devices/{id}/lifecycle/recreate',
  ])('documents the trusted owner quota for %s', (path) => {
    expect(document.paths[path]?.post?.parameters).toContainEqual(
      expect.objectContaining({
        name: 'x-rebroid-max-open-apps',
        in: 'header',
      }),
    );
  });

  it('documents the trusted egress permission for network policy changes', () => {
    const operation =
      document.paths['/api/v1/devices/{id}/network-policy']?.patch;
    expect(operation?.parameters).toContainEqual(
      expect.objectContaining({
        name: 'x-rebroid-allow-broad-egress',
        in: 'header',
        required: false,
        schema: {
          type: 'string',
          enum: ['true', 'false'],
          default: 'false',
        },
      }),
    );
  });

  it.each(['/api/v1/devices', '/api/v1/devices/{id}/clone'])(
    'documents the trusted image grants for %s',
    (path) => {
      expect(document.paths[path]?.post?.parameters).toContainEqual(
        expect.objectContaining({
          name: 'x-rebroid-image-access',
          in: 'header',
          schema: {
            type: 'string',
            enum: ['none', 'redroid', 'custom', 'all', 'admin'],
          },
        }),
      );
    },
  );

  it('documents why a backup is refused and how the web snapshot arrives', () => {
    expect(
      document.paths['/api/v1/backups/jobs']?.post?.responses,
    ).toMatchObject({
      201: expect.any(Object),
      409: expect.any(Object),
      507: expect.any(Object),
    });
    expect(
      document.paths['/api/v1/backups/jobs/{id}/web-snapshot']?.put
        ?.requestBody,
    ).toMatchObject({
      content: {
        'multipart/form-data': {
          schema: {
            required: expect.arrayContaining(['database', 'webSchemaVersion']),
          },
        },
      },
    });
  });

  it('answers a requested restore before it runs', () => {
    expect(
      document.paths['/api/v1/backups/restore']?.post?.responses,
    ).toMatchObject({ 202: expect.any(Object) });
  });

  it('keeps browser backup transfers out of the shared-secret API', () => {
    expect(
      Object.keys(document.paths).filter((path) => path.includes('transfer')),
    ).toEqual([]);
  });
});
