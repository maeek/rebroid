import { describe, it, expect, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { WorkflowWebhooksController } from './workflow-webhooks.controller';

const owner = { ownerUserId: 'owner-1' };
const endpointId = '3f0c1f0e-5a8e-4f43-9d55-0d4ab1f0e001';
const listenerId = '3f0c1f0e-5a8e-4f43-9d55-0d4ab1f0e002';
const capability = 'a'.repeat(43);

const createController = () => {
  const repo = {
    create: vi.fn().mockResolvedValue({ capability }),
    rename: vi.fn().mockResolvedValue({ id: endpointId }),
    updateSettings: vi.fn().mockResolvedValue({ id: endpointId }),
    setEnabled: vi.fn().mockResolvedValue({ id: endpointId }),
  };
  const service = {
    addListener: vi.fn().mockResolvedValue({ id: endpointId }),
    updateListener: vi.fn().mockResolvedValue({ id: endpointId }),
    deliver: vi.fn().mockResolvedValue({ deliveryId: 'delivery-1' }),
  };
  const features = { assertEnabled: vi.fn() };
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
} as const;

describe('WorkflowWebhooksController', () => {
  describe('endpoint changes', () => {
    it('creates an endpoint with its name and settings', async () => {
      const { repo, controller } = createController();

      await controller.create(owner, {
        name: 'Deploy hook',
        allowedMethods: ['POST', 'PUT'],
        expiresAt: null,
      });

      expect(repo.create).toHaveBeenCalledWith('owner-1', 'Deploy hook', {
        allowedMethods: ['POST', 'PUT'],
        expiresAt: null,
      });
    });

    it('renames an endpoint', async () => {
      const { repo, controller } = createController();

      await controller.rename(owner, endpointId, { name: 'Renamed' });

      expect(repo.rename).toHaveBeenCalledWith(
        'owner-1',
        endpointId,
        'Renamed',
      );
    });

    it('updates settings', async () => {
      const { repo, controller } = createController();

      await controller.updateSettings(owner, endpointId, {
        allowedMethods: ['GET'],
      });
      expect(repo.updateSettings).toHaveBeenCalledWith('owner-1', endpointId, {
        allowedMethods: ['GET'],
      });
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
  });

  describe('listeners', () => {
    it('adds a listener through the service', async () => {
      const { service, controller } = createController();

      await controller.addListener(owner, endpointId, {
        ...listener,
        profileName: 'work',
      });

      expect(service.addListener).toHaveBeenCalledWith('owner-1', endpointId, {
        ...listener,
        profileName: 'work',
      });
    });

    it('updates a listener with the patch', async () => {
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
  });
});
