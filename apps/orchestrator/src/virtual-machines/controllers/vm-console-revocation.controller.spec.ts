import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import {
  SharedSecretGuard,
  secretHeaderName,
} from '../../security/shared-secret.guard';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { VmConsoleRevocationController } from './vm-console-revocation.controller';

const secret = 'service-secret-for-the-test';
const url = '/virtual-machines/console/sessions/revoke';

describe('VmConsoleRevocationController', () => {
  let server: NestFastifyApplication;
  const sessions = { revokeForUsers: jest.fn() };

  beforeEach(async () => {
    sessions.revokeForUsers.mockReset().mockReturnValue(3);
    const module = await Test.createTestingModule({
      controllers: [VmConsoleRevocationController],
      providers: [
        { provide: ConsoleSessionService, useValue: sessions },
        {
          provide: ConfigService,
          useValue: new ConfigService({ app: { sharedSecret: secret } }),
        },
        SharedSecretGuard,
        { provide: APP_GUARD, useExisting: SharedSecretGuard },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => server.close());

  const revoke = (payload: unknown, headers: Record<string, string> = {}) =>
    server.inject({
      method: 'POST',
      url,
      headers: { [secretHeaderName]: secret, ...headers },
      payload: payload as object,
    });

  it('revokes the accounts and answers how many consoles and sessions closed', async () => {
    const response = await revoke({ ownerUserIds: ['alice', 'bob'] });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ revoked: 3 });
    expect(sessions.revokeForUsers).toHaveBeenCalledWith(['alice', 'bob']);
  });

  it.each([
    ['missing', {}],
    ['wrong', { [secretHeaderName]: 'not-the-secret' }],
  ])('refuses a request whose shared secret is %s', async (_label, headers) => {
    const response = await server.inject({
      method: 'POST',
      url,
      headers,
      payload: { ownerUserIds: ['alice'] },
    });

    expect(response.statusCode).toBe(401);
    expect(sessions.revokeForUsers).not.toHaveBeenCalled();
  });

  it.each([
    ['no body fields', {}],
    ['no accounts', { ownerUserIds: [] }],
    ['a blank account', { ownerUserIds: [' '] }],
    ['a padded account', { ownerUserIds: [' alice'] }],
    ['an account that is not text', { ownerUserIds: [7] }],
    ['too many accounts', { ownerUserIds: Array(257).fill('alice') }],
    ['an unknown field', { ownerUserIds: ['alice'], reason: 'x' }],
  ])('answers 400 for %s without revoking', async (_label, payload) => {
    const response = await revoke(payload);

    expect(response.statusCode).toBe(400);
    expect(sessions.revokeForUsers).not.toHaveBeenCalled();
  });
});
