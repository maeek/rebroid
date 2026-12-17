import { ValidationPipe } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { VmConsoleRevocationController } from './vm-console-revocation.controller';

const url = '/virtual-machines/console/sessions/revoke';

describe('VmConsoleRevocationController', () => {
  let server: NestFastifyApplication;
  const sessions = { revokeForUsers: jest.fn() };

  beforeEach(async () => {
    sessions.revokeForUsers.mockReset().mockReturnValue(3);
    const module = await Test.createTestingModule({
      controllers: [VmConsoleRevocationController],
      providers: [{ provide: ConsoleSessionService, useValue: sessions }],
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

  // The shared secret is the platform's global guard; app.module.spec covers it for this route.
  const revoke = (payload: unknown) =>
    server.inject({ method: 'POST', url, payload: payload as object });

  it('revokes the accounts and answers how many consoles and sessions closed', async () => {
    const response = await revoke({ ownerUserIds: ['alice', 'bob'] });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ revoked: 3 });
    expect(sessions.revokeForUsers).toHaveBeenCalledWith(['alice', 'bob']);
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
