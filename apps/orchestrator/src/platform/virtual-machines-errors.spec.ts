import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  errorMachine,
  openErrorWorld,
} from '../virtual-machines/testing/error-world';
import {
  configureFastifyPlatform,
  createFastifyAdapter,
} from './http-platform';

type ErrorWorld = Awaited<ReturnType<typeof openErrorWorld>>;

const { hostId, uuid } = errorMachine;
const machine = `hosts/${hostId}/machines/${uuid}`;
const recipe = { osPreset: 'ubuntu', firmware: 'none' };
const template = { name: 'Lab', hostId, recipe, enabled: true };

/** The error bodies web reads, through the pipe, filter and adapter of the real application. */
describe('virtual machine error bodies', () => {
  let app: NestFastifyApplication;
  let world: ErrorWorld;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    world = await openErrorWorld();
    app = world.module.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(undefined, 'error'),
    );
    await configureFastifyPlatform(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
    await world.close();
  });

  const send = async (route: string, payload?: unknown) => {
    const [method, path] = route.split(' ') as ['GET', string];
    const response = await app.inject({
      method,
      url: `/api/v1/virtual-machines/${path}`,
      headers: {
        'x-rebroid-vm-user': 'admin',
        'x-rebroid-vm-scope': 'all',
        ...(payload !== undefined && { 'content-type': 'application/json' }),
      },
      payload:
        payload === undefined || typeof payload === 'string'
          ? payload
          : JSON.stringify(payload),
    });
    return { status: response.statusCode, body: response.body };
  };

  /** Compares the text of the answer, so the order of its keys counts too. */
  const expectError = async (
    route: string,
    payload: unknown,
    status: number,
    error: Record<string, unknown>,
  ) => {
    const response = await send(route, payload);
    const { fields, retryable, errors, applied, code, message } = error;
    expect(response).toEqual({
      status,
      body: JSON.stringify({
        fields,
        retryable,
        errors,
        applied,
        statusCode: status,
        code,
        message,
      }),
    });
  };

  const snapshots = `POST ${machine}/snapshots`;

  it.each([
    ['a value of the wrong form', snapshots, { name: '-x' }, ['name']],
    ['no body', snapshots, undefined, ['name']],
    ['null as the body', snapshots, 'null', ['name']],
    ['an unknown key', snapshots, { name: 'x', zzz: 1 }, ['zzz']],
    [
      'an unknown key deeper down',
      `PATCH ${machine}/tuning`,
      { scope: 'live', numa: { mode: 'strict', zzz: 1 } },
      ['numa'],
    ],
    [
      'a number sent as text',
      `PATCH ${machine}/tuning`,
      { scope: 'live', vcpus: '2' },
      ['vcpus'],
    ],
    [
      'a template name that is too long',
      'POST templates',
      { ...template, name: 'x'.repeat(81) },
      ['name'],
    ],
    [
      'a recipe that is no object',
      `POST hosts/${hostId}/machines/preview`,
      { name: 'lab', recipe: [] },
      ['recipe'],
    ],
    [
      'an unknown field of a usage read',
      'POST pulses',
      { machines: [{ hostId, uuid, more: 1 }] },
      ['machines'],
    ],
  ])('names the fields of %s', async (_, route, payload, fields) => {
    const { status, body } = await send(route, payload);
    const answer = JSON.parse(body) as Record<string, unknown>;
    expect(status).toBe(400);
    expect(Object.keys(answer)).toEqual([
      'fields',
      'statusCode',
      'code',
      'message',
    ]);
    expect(answer).toEqual({
      fields,
      statusCode: 400,
      code: 'validation',
      message: expect.stringMatching(/./),
    });
  });

  it('answers broken JSON without fields', async () => {
    const { status, body } = await send(snapshots, '{"name":');
    expect(status).toBe(400);
    expect(JSON.parse(body)).toEqual({
      statusCode: 400,
      code: 'validation',
      message: expect.stringMatching(/JSON/),
    });
  });

  it('keeps the answer to a large refused body small', async () => {
    const { status, body } = await send(`PATCH ${machine}/tuning`, {
      scope: 'live',
      vcpuPins: Array.from({ length: 20 }, () => ({
        vcpu: 0,
        cpus: Array.from({ length: 1_000 }, () => ''),
      })),
    });
    expect(status).toBe(400);
    expect(JSON.parse(body)).toMatchObject({ fields: ['vcpuPins'] });
    expect(body.length).toBeLessThan(20_000);
  });

  it('names what a block job is missing and an unknown delete scope', async () => {
    await expectError(
      `POST ${machine}/storage/disks/vda/job`,
      { kind: 'copy' },
      400,
      {
        fields: ['destination'],
        code: 'validation',
        message: 'A copy needs a destination.',
      },
    );
    await expectError(
      `POST ${machine}/storage/disks/vda/job`,
      { kind: 'commit', active: true },
      400,
      {
        fields: ['base'],
        code: 'validation',
        message:
          'A commit needs a base, the revision of the chain, and either `active` or a top.',
      },
    );
    await expectError(
      `DELETE ${machine}/storage/checkpoints/c?children=some`,
      undefined,
      400,
      {
        fields: ['children'],
        code: 'validation',
        message: 'Unknown checkpoint delete scope.',
      },
    );
  });

  it('says what is wrong with a recipe', async () => {
    await expectError(
      `POST hosts/${hostId}/machines/preview`,
      { name: 'lab', recipe },
      400,
      {
        fields: ['firmware'],
        code: 'invalid_recipe',
        message: 'Expected one of bios, uefi, uefi-secure.',
      },
    );
    await expectError('POST templates', template, 400, {
      fields: ['recipe.firmware'],
      code: 'invalid_template',
      message: 'Expected one of bios, uefi, uefi-secure.',
    });
  });

  it('names the refused parts of a definition and how many tuning changes came before', async () => {
    const { body } = await send(`GET ${machine}/definition`);
    const { revision } = JSON.parse(body) as { revision: string };
    await expectError(
      `PATCH ${machine}/definition`,
      {
        expectedRevision: revision,
        resources: { vcpus: 0, memoryMiB: 512 },
        devices: [],
      },
      422,
      {
        errors: [{ deviceId: null, field: 'vcpus', code: 'invalid' }],
        code: 'definition_invalid',
        message: 'The change was refused. See `errors` for the parts.',
      },
    );
    await expectError(
      `PATCH ${machine}/definition`,
      { expectedRevision: '0'.repeat(64), devices: [] },
      409,
      {
        code: 'definition_conflict',
        message: 'The machine’s definition changed since it was read.',
      },
    );
    await expectError(
      `PATCH ${machine}/tuning`,
      { scope: 'live', vcpus: 2, vcpuPins: [{ vcpu: 0, cpus: [9] }] },
      422,
      {
        errors: [{ field: 'vcpuPins.0.cpus', code: 'cpus_out_of_range' }],
        applied: 1,
        code: 'definition_invalid',
        message: 'Host CPU 9 does not exist.',
      },
    );
  });

  it('answers not found for a snapshot name no snapshot can have', () =>
    expectError(`DELETE ${machine}/snapshots/-x`, undefined, 404, {
      code: 'not_found',
      message: 'Not Found',
    }));

  it('says in one sentence what is wrong with a tag', () =>
    expectError(`PUT ${machine}/metadata`, { tags: ['a\nb'] }, 400, {
      code: 'validation',
      message: 'A tag must be 1 to 32 characters without control characters.',
    }));

  it.each<[Parameters<ErrorWorld['failNextRead']>[0], number, string]>([
    ['NotFound', 404, 'not_found'],
    ['InvalidState', 409, 'invalid_state'],
    ['Unsupported', 422, 'unsupported'],
    ['ConnectionLost', 503, 'connection_lost'],
    ['Timeout', 503, 'timeout'],
    ['HostUnavailable', 503, 'host_unavailable'],
    ['Denied', 502, 'denied'],
    ['Failed', 502, 'failed'],
  ])('answers %s of libvirt with %i `%s`', async (kind, status, code) => {
    const message = world.failNextRead(kind);
    await expectError(`GET ${machine}`, undefined, status, {
      // A read may always be sent again once the host answers.
      ...(status === 503 && { retryable: true }),
      code,
      message,
    });
  });
});
