import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ExternalAutomationOperation } from '@rebroid/core/android/android-device';
import { z } from 'zod';
import { MetricsService } from '../../../metrics/metrics.service';
import type {
  AndroidAutomationApplication,
  AndroidConnectedAdapters,
  ExternalAutomationApplication,
} from '../../contracts/android-apps-automation.port';
import { TargetOperationError } from '../../../workflow-targets/contracts/machine-ports';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalDevicesRepository } from './external-devices.repository';
import { ExternalDeviceUnattendedConnect } from './external-device-unattended-connect.service';

const unavailable = () =>
  new ConflictException({
    code: 'external_adb_attachment_changed',
    message:
      'This workflow requires the external attachment that was verified when it was queued.',
  });
/** Repeating these after a lost answer is harmless. */
const readOperations = new Set<ExternalAutomationOperation['operation']>([
  'dumpUi',
  'readClipboard',
]);

/** The broker does not say whether an operation reached the device before it failed. */
const mayHaveRun = (error: unknown): never => {
  if (!(error instanceof ServiceUnavailableException)) throw error;
  throw new ServiceUnavailableException(error.getResponse(), {
    cause: new TargetOperationError(error.message, 'uncertain'),
  });
};
const executed = z.object({ executed: z.literal(true) });
const clipboard = z.object({ text: z.string(), supported: z.boolean() });

@Injectable()
export class ExternalAutomationDeviceService {
  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly registrations: ExternalAndroidDevicesService,
    private readonly unattended: ExternalDeviceUnattendedConnect,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async find(id: string): Promise<ExternalAutomationApplication | null> {
    const device = await this.devices.findById(id);
    if (!device) return null;
    return {
      id,
      name: device.name,
      kind: 'external',
      ownerUserId: device.ownerUserId,
      attachmentId: device.connection.attachmentId,
      unattendedConnect: await this.unattended.allowsUnattendedConnect(device),
    };
  }

  connectUnattended(
    id: string,
    ownerUserId: string,
    limits: { maxOpenDevices?: number; maxSessionSeconds?: number },
    signal: AbortSignal,
  ) {
    return this.unattended.connectUnattended(id, ownerUserId, limits, signal);
  }

  releaseUnattended(id: string, attachmentId: string) {
    return this.unattended.releaseUnattended(id, attachmentId);
  }

  async assertCurrent(
    expected: ExternalAutomationApplication,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    this.registrations.assertEnabled();
    const device = await this.devices.findById(expected.id);
    if (!device || device.ownerUserId !== expected.ownerUserId)
      throw new NotFoundException('Target device not found.');
    if (
      !expected.attachmentId ||
      device.connection.state !== 'ready' ||
      expected.attachmentId !== device.connection.attachmentId ||
      !device.attemptId
    ) {
      this.metrics?.externalStaleAttachment('automation');
      throw unavailable();
    }
    const observation = await this.broker.inspect(
      device.id,
      device.attemptId,
      signal,
    );
    if (
      observation.state !== 'ready' ||
      observation.attachmentId !== expected.attachmentId
    ) {
      this.metrics?.externalStaleAttachment('automation');
      throw unavailable();
    }
    signal?.throwIfAborted();
    await this.registrations.recordAttachmentActivity(
      device.id,
      expected.attachmentId,
    );
    return { ...expected, attachmentId: expected.attachmentId };
  }

  adapters(): AndroidConnectedAdapters {
    const attachment = (app: AndroidAutomationApplication) => {
      if (app.kind !== 'external' || !app.attachmentId) throw unavailable();
      return app.attachmentId;
    };
    const send = <T>(
      app: AndroidAutomationApplication,
      input: ExternalAutomationOperation,
      schema: z.ZodType<T>,
      signal?: AbortSignal,
    ) => {
      const answer = this.broker.automate(
        app.id,
        attachment(app),
        input,
        schema,
        signal,
      );
      return readOperations.has(input.operation)
        ? answer
        : answer.catch(mayHaveRun);
    };
    const adb: AndroidConnectedAdapters['adb'] = {
      tap: (app, x, y, signal) =>
        send(app, { operation: 'tap', x, y }, executed, signal),
      swipe: (app, points, signal) =>
        send(app, { operation: 'swipe', ...points }, executed, signal),
      inputText: (app, text, signal) =>
        send(app, { operation: 'text', text }, executed, signal),
      key: (app, key, signal) =>
        send(app, { operation: 'key', key }, executed, signal),
      setClipboard: (app, text, signal) =>
        send(app, { operation: 'writeClipboard', text }, clipboard, signal),
      getClipboard: (app, signal) =>
        send(app, { operation: 'readClipboard' }, clipboard, signal),
      launchPackage: (app, packageName, signal) =>
        send(
          app,
          { operation: 'launch', packageName },
          z.object({ installed: z.boolean(), launched: z.boolean() }),
          signal,
        ),
      screenshot: async (app, signal) => {
        const { pngBase64 } = await this.broker.screenshot(
          app.id,
          attachment(app),
          signal,
        );
        return {
          mimeType: 'image/png',
          dataUrl: `data:image/png;base64,${pngBase64}`,
          capturedAt: new Date().toISOString(),
        };
      },
      dumpUi: async (app, signal) => ({
        ...(await send(
          app,
          { operation: 'dumpUi' },
          z.object({
            status: z.enum(['available', 'failed']),
            xml: z
              .string()
              .max(2 * 1024 * 1024)
              .optional(),
          }),
          signal,
        )),
        dumpedAt: new Date().toISOString(),
      }),
    };
    return {
      adb,
      display: {
        viewerControl: async (app, command, signal) => {
          await send(app, { operation: 'viewer', command }, executed, signal);
        },
      },
    };
  }
}
