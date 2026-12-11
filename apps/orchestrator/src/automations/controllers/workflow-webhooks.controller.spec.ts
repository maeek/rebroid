import { BadRequestException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { WorkflowWebhooksController } from './workflow-webhooks.controller';

const owner = { ownerUserId: 'owner-1' };
const endpointId = '3f0c1f0e-5a8e-4f43-9d55-0d4ab1f0e001';
const listenerId = '3f0c1f0e-5a8e-4f43-9d55-0d4ab1f0e002';
const capability = 'a'.repeat(43);

const createController = () => {
  const repo = {
    list: jest.fn().mockResolvedValue([]),
    listSummaries: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue({ id: endpointId }),
    create: jest.fn().mockResolvedValue({ capability }),
    copyUrl: jest.fn().mockResolvedValue({ capability }),
    rename: jest.fn().mockResolvedValue({ id: endpointId }),
    updateSettings: jest.fn().mockResolvedValue({ id: endpointId }),
    setEnabled: jest.fn().mockResolvedValue({ id: endpointId }),
    remove: jest.fn().mockResolvedValue({ id: endpointId }),
    rotate: jest.fn().mockResolvedValue({ capability }),
    removeListener: jest.fn().mockResolvedValue({ id: endpointId }),
    workflowDeliveries: jest.fn().mockResolvedValue([]),
    deliveries: jest.fn().mockResolvedValue([]),
  };
  const service = {
    addListener: jest.fn().mockResolvedValue({ id: endpointId }),
    updateListener: jest.fn().mockResolvedValue({ id: endpointId }),
    deliver: jest.fn().mockResolvedValue({ deliveryId: 'delivery-1' }),
  };
  const features = { assertEnabled: jest.fn() };
  const controller = new WorkflowWebhooksController(
    repo as never,
    service as never,
    features as never,
  );
  return { repo, service, features, controller };
};

const listener = {
  workflowRevision: 2,
  workflowId: 'workflow-1',
  targetDeviceId: 'device-1',
  startPolicy: 'require-running',
  mappings: { marker: '/body/marker' },
};

describe('WorkflowWebhooksController', () => {
  describe('owner-scoped routes', () => {
    it.each([
      ['list', [], [owner.ownerUserId]],
      ['listSummaries', [], [owner.ownerUserId]],
      ['get', [endpointId], [owner.ownerUserId, endpointId]],
      ['remove', [endpointId], [owner.ownerUserId, endpointId]],
      ['copyUrl', [endpointId], [owner.ownerUserId, endpointId]],
      ['rotate', [endpointId], [owner.ownerUserId, endpointId]],
      ['deliveries', [endpointId], [owner.ownerUserId, endpointId]],
      ['workflowDeliveries', ['workflow-1'], [owner.ownerUserId, 'workflow-1']],
      [
        'removeListener',
        [endpointId, listenerId],
        [owner.ownerUserId, endpointId, listenerId],
      ],
    ] as const)(
      '%s delegates to the repository for the current owner',
      async (route, args, expected) => {
        const { repo, controller } = createController();
        const handler = controller[route] as (
          ...input: unknown[]
        ) => Promise<unknown>;

        const result = await handler.call(controller, owner, ...args);

        expect(repo[route]).toHaveBeenCalledWith(...expected);
        expect(result).toEqual(await repo[route].mock.results[0]?.value);
      },
    );
  });

  describe('endpoint changes', () => {
    it('creates an endpoint with a trimmed name and its settings', async () => {
      const { repo, controller } = createController();

      await controller.create(owner, {
        name: '  Deploy hook ',
        allowedMethods: ['POST', 'PUT'],
        expiresAt: null,
      });

      expect(repo.create).toHaveBeenCalledWith('owner-1', 'Deploy hook', {
        allowedMethods: ['POST', 'PUT'],
        expiresAt: null,
      });
    });

    it.each([
      ['an empty name', { name: '   ' }],
      ['a long name', { name: 'x'.repeat(121) }],
      ['unknown fields', { name: 'Hook', secret: 'x' }],
      ['duplicate methods', { name: 'Hook', allowedMethods: ['GET', 'GET'] }],
      ['a non-object body', 'Hook'],
    ])('rejects creation with %s', (_case, body) => {
      const { repo, controller } = createController();

      expect(() => controller.create(owner, body)).toThrow(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('renames an endpoint', async () => {
      const { repo, controller } = createController();

      await controller.rename(owner, endpointId, { name: ' Renamed ' });

      expect(repo.rename).toHaveBeenCalledWith(
        'owner-1',
        endpointId,
        'Renamed',
      );
    });

    it('updates settings and rejects an empty settings change', async () => {
      const { repo, controller } = createController();

      await controller.updateSettings(owner, endpointId, {
        allowedMethods: ['GET'],
      });
      expect(repo.updateSettings).toHaveBeenCalledWith('owner-1', endpointId, {
        allowedMethods: ['GET'],
      });

      expect(() => controller.updateSettings(owner, endpointId, {})).toThrow(
        BadRequestException,
      );
      expect(repo.updateSettings).toHaveBeenCalledTimes(1);
    });

    it('requires the workflows feature only to enable an endpoint', async () => {
      const { repo, features, controller } = createController();

      await controller.enable(owner, endpointId, { enabled: false });
      expect(features.assertEnabled).not.toHaveBeenCalled();
      expect(repo.setEnabled).toHaveBeenLastCalledWith(
        'owner-1',
        endpointId,
        false,
      );

      await controller.enable(owner, endpointId, { enabled: true });
      expect(features.assertEnabled).toHaveBeenCalledWith('feature.workflows');
      expect(repo.setEnabled).toHaveBeenLastCalledWith(
        'owner-1',
        endpointId,
        true,
      );
    });

    it('does not enable an endpoint while the workflows feature is disabled', () => {
      const { repo, features, controller } = createController();
      features.assertEnabled.mockImplementation(() => {
        throw new Error('disabled');
      });

      expect(() =>
        controller.enable(owner, endpointId, { enabled: true }),
      ).toThrow('disabled');
      expect(repo.setEnabled).not.toHaveBeenCalled();
    });

    it('rejects a non-boolean enabled value', () => {
      const { repo, controller } = createController();

      expect(() =>
        controller.enable(owner, endpointId, { enabled: 'true' }),
      ).toThrow(BadRequestException);
      expect(repo.setEnabled).not.toHaveBeenCalled();
    });
  });

  describe('listeners', () => {
    it('adds a parsed listener through the service', async () => {
      const { service, controller } = createController();

      await controller.addListener(owner, endpointId, {
        ...listener,
        profileName: ' work ',
      });

      expect(service.addListener).toHaveBeenCalledWith('owner-1', endpointId, {
        ...listener,
        profileName: 'work',
      });
    });

    it.each([
      ['a missing workflow revision', { ...listener, workflowRevision: -1 }],
      ['an invalid mapping pointer', { ...listener, mappings: { a: 'x' } }],
      ['an unknown start policy', { ...listener, startPolicy: 'always' }],
      ['unknown fields', { ...listener, extra: true }],
    ])('rejects a listener with %s', (_case, body) => {
      const { service, controller } = createController();

      expect(() => controller.addListener(owner, endpointId, body)).toThrow(
        BadRequestException,
      );
      expect(service.addListener).not.toHaveBeenCalled();
    });

    it('updates a listener with the parsed patch', async () => {
      const { service, controller } = createController();
      const patch = {
        workflowRevision: 3,
        revision: 1,
        secretChanges: { token: null },
      };

      await controller.updateListener(owner, endpointId, listenerId, patch);

      expect(service.updateListener).toHaveBeenCalledWith(
        'owner-1',
        endpointId,
        listenerId,
        patch,
      );
    });

    it('rejects a listener patch without a positive revision', () => {
      const { service, controller } = createController();

      expect(() =>
        controller.updateListener(owner, endpointId, listenerId, {
          workflowRevision: 3,
          revision: 0,
        }),
      ).toThrow(BadRequestException);
      expect(service.updateListener).not.toHaveBeenCalled();
    });
  });

  describe('deliver', () => {
    const request = { id: 'request-1' } as FastifyRequest;

    it('passes the capability, raw body, idempotency key, request id and method', async () => {
      const { service, controller } = createController();

      await expect(
        controller.deliver(
          {
            capability,
            raw: '{"marker":"value"}',
            idempotencyKey: 'delivery-key-1',
            method: 'PUT',
          },
          request,
        ),
      ).resolves.toEqual({ deliveryId: 'delivery-1' });

      expect(service.deliver).toHaveBeenCalledWith(
        capability,
        '{"marker":"value"}',
        'delivery-key-1',
        'request-1',
        'PUT',
      );
    });

    it('leaves the optional method and idempotency key undefined', async () => {
      const { service, controller } = createController();

      await controller.deliver({ capability, raw: '' }, request);

      expect(service.deliver).toHaveBeenCalledWith(
        capability,
        '',
        undefined,
        'request-1',
        undefined,
      );
    });

    it('accepts a raw body of exactly 64 KiB', async () => {
      const { service, controller } = createController();

      await controller.deliver({ capability, raw: 'x'.repeat(65536) }, request);

      expect(service.deliver).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a short capability', { capability: 'a'.repeat(42), raw: '' }],
      [
        'a capability with invalid characters',
        { capability: `${'a'.repeat(42)}+`, raw: '' },
      ],
      ['a missing raw body', { capability }],
      ['a raw body over 64 KiB', { capability, raw: 'x'.repeat(65537) }],
      [
        'a multi-byte raw body over 64 KiB',
        { capability, raw: 'é'.repeat(32769) },
      ],
      ['an unknown method', { capability, raw: '', method: 'TRACE' }],
      ['a lowercase method', { capability, raw: '', method: 'post' }],
      [
        'an idempotency key with spaces',
        { capability, raw: '', idempotencyKey: 'has space' },
      ],
      ['an empty idempotency key', { capability, raw: '', idempotencyKey: '' }],
      [
        'an idempotency key over 128 characters',
        { capability, raw: '', idempotencyKey: 'k'.repeat(129) },
      ],
      ['unknown fields', { capability, raw: '', headers: {} }],
    ])('rejects a delivery with %s', (_case, body) => {
      const { service, controller } = createController();

      expect(() => controller.deliver(body, request)).toThrow(
        BadRequestException,
      );
      expect(service.deliver).not.toHaveBeenCalled();
    });
  });
});
