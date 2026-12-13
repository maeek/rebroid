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
  expect(document.paths[path]?.[method]?.requestBody).toBeUndefined();
};

describe('orchestrator OpenAPI domain contract', () => {
  it('exposes the managed device contract and lifecycle routes', () => {
    expect(document.paths['/api/v1/devices']).toBeDefined();
    expect(document.paths['/api/v1/devices']?.post?.requestBody).toMatchObject({
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/CreateManagedAndroidDeviceDto',
          },
        },
      },
    });
    expect(
      document.components.schemas.CreateManagedAndroidDeviceDto,
    ).toMatchObject({
      properties: { kind: { enum: ['managed'] } },
      required: expect.arrayContaining(['kind', 'name']),
    });
    expect(
      document.paths['/api/v1/devices/{id}/lifecycle/start'],
    ).toBeDefined();
    expect(
      document.paths['/api/v1/devices/{id}/runtime/data-files'],
    ).toBeDefined();
    expect(document.paths['/api/v1/devices/{id}/viewer/session']).toBeDefined();
  });

  it('exposes platform Docker routes', () => {
    expect(document.paths['/api/v1/platform/docker/networks']).toBeDefined();
    expect(document.paths['/api/v1/platform/docker/volumes']).toBeDefined();
    expect(
      document.paths['/api/v1/platform/docker/volumes/sizes/refresh']?.post,
    ).toBeDefined();
    expect(
      document.paths['/api/v1/platform/docker/volumes/{name}']?.get,
    ).toBeDefined();
    expect(document.paths['/api/v1/platform/docker/images/{id}']).toBeDefined();
    expect(
      document.paths['/api/v1/platform/display-sidecar/health'],
    ).toBeDefined();
  });

  it('exposes an optional expansion flag and a typed sidecar log tail', () => {
    const logs = document.paths['/api/v1/platform/display-sidecar/logs']?.get;
    expect(logs?.parameters).toEqual([
      {
        name: 'expanded',
        in: 'query',
        required: false,
        schema: { type: 'boolean' },
      },
    ]);
    expect(logs?.responses).toMatchObject({
      200: {
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/DockerSidecarLogTailDto' },
          },
        },
      },
    });
  });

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
    expectNoRequestBody('/api/v1/platform/docker/networks/{id}', 'delete');
    expectNoRequestBody('/api/v1/platform/docker/images/{id}', 'delete');
    expectNoRequestBody(
      '/api/v1/platform/display-sidecar/sessions/{id}',
      'delete',
    );
  });

  it('requires the authenticated web account and runtime version for viewer activity', () => {
    const activity =
      document.paths['/api/v1/devices/{id}/viewer/activity']?.post;
    expect(activity?.requestBody).toMatchObject({
      required: true,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/ApplicationViewerActivityDto' },
        },
      },
    });
    expect(
      document.components.schemas.ApplicationViewerActivityDto,
    ).toMatchObject({
      required: expect.arrayContaining(['ownerUserId', 'runtimeKey']),
    });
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

  it('exposes the backup job, estimate and file routes', () => {
    const jobs = document.paths['/api/v1/backups/jobs'];
    expect(jobs?.post?.requestBody).toMatchObject({
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateBackupJobDto' },
        },
      },
    });
    expect(jobs?.post?.responses).toMatchObject({
      201: {
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/BackupJobDto' },
          },
        },
      },
      409: expect.any(Object),
      507: expect.any(Object),
    });
    expect(jobs?.get).toBeDefined();
    expect(document.paths['/api/v1/backups/jobs/{id}']?.get).toBeDefined();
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
    expectNoRequestBody('/api/v1/backups/jobs/{id}/cancel', 'post');
    expect(
      document.paths['/api/v1/backups/estimate']?.post?.responses,
    ).toMatchObject({
      200: {
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/BackupEstimateDto' },
          },
        },
      },
    });
    expect(document.paths['/api/v1/backups/files']?.get).toBeDefined();
    expectNoRequestBody('/api/v1/backups/files/{fileName}', 'delete');
    expect(document.components.schemas.BackupJobDto).toMatchObject({
      required: expect.arrayContaining([
        'status',
        'phase',
        'bytesWritten',
        'fileName',
        'skippedDevices',
        'stoppedDeviceIds',
      ]),
    });
    expect(document.components.schemas.BackupFileDto).toMatchObject({
      properties: { manifest: { nullable: true } },
    });
  });

  it('exposes the restore preflight, request, status, result and setup eligibility routes', () => {
    expect(
      document.paths['/api/v1/backups/restore/preflights']?.post?.requestBody,
    ).toMatchObject({
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/StartRestorePreflightDto' },
        },
      },
    });
    expect(
      document.paths['/api/v1/backups/restore/preflights/{id}']?.get,
    ).toBeDefined();
    expect(
      document.paths['/api/v1/backups/restore']?.post?.responses,
    ).toMatchObject({
      202: {
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/RestoreRequestedDto' },
          },
        },
      },
    });
    expect(document.paths['/api/v1/backups/restore/status']?.get).toBeDefined();
    expect(document.paths['/api/v1/backups/restore/result']?.get).toBeDefined();
    expectNoRequestBody('/api/v1/backups/restore/result/dismiss', 'post');
    expect(
      document.paths['/api/v1/backups/restore/setup-eligibility']?.get,
    ).toBeDefined();
    expect(document.components.schemas.RequestRestoreDto).toMatchObject({
      properties: { entryPoint: { enum: ['console', 'setup'] } },
      required: expect.arrayContaining([
        'preflightId',
        'keepCurrentDeviceData',
        'entryPoint',
      ]),
    });
    expect(document.components.schemas.RestoreStatusDto).toMatchObject({
      properties: {
        state: { enum: ['idle', 'preflight', 'quiescing', 'restarting'] },
      },
    });
  });

  it('keeps browser backup transfers out of the shared-secret API', () => {
    expect(
      Object.keys(document.paths).filter((path) => path.includes('transfer')),
    ).toEqual([]);
  });
});
