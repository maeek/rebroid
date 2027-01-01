import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ExternalAutomationOperation } from '@rebroid/core/android/android-device';
import type {
  DevicePackageChange,
  DevicePackageList,
} from '@rebroid/core/android/device-packages';
import { z } from 'zod';
import { MetricsService } from '../../../metrics/metrics.service';
import {
  apkInstallUnanswered,
  apkRefused,
} from '../../common/utils/apk-install-failure';
import type {
  AndroidAutomationApplication,
  AndroidConnectedAdapters,
  AndroidOperationLimits,
  ExternalAutomationApplication,
} from '../../contracts/android-apps-automation.port';
import {
  targetFailureOf,
  TargetOperationError,
} from '../../../workflow-targets/contracts/machine-ports';
import {
  ExternalAdbBrokerClient,
  readOperations,
} from './external-adb-broker.client';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalDevicesRepository } from './external-devices.repository';
import { ExternalDeviceUnattendedConnect } from './external-device-unattended-connect.service';

const unavailable = () =>
  new ConflictException({
    code: 'external_adb_attachment_changed',
    message:
      'This workflow requires the external attachment that was verified when it was queued.',
  });
/** The attachment that the run started with. The broker refuses the operation once the device has another. */
const attachmentOf = (app: AndroidAutomationApplication) => {
  if (app.kind !== 'external' || !app.attachmentId) throw unavailable();
  return app.attachmentId;
};

/** What is left for an operation, which the broker ends by itself. */
const budgetOf = ({
  timeoutMs,
  deadline = Infinity,
}: Pick<AndroidOperationLimits, 'timeoutMs' | 'deadline'>) => {
  const budget = Math.floor(Math.min(timeoutMs, deadline - Date.now()));
  if (budget <= 0)
    throw new DOMException('ADB command deadline reached.', 'TimeoutError');
  return budget;
};

/** The broker does not say whether an operation reached the device before it failed. */
const mayHaveRun = (error: unknown): never => {
  if (!(error instanceof ServiceUnavailableException)) throw error;
  throw new ServiceUnavailableException(error.getResponse(), {
    cause: new TargetOperationError(error.message, 'uncertain'),
  });
};
const executed = z.object({ executed: z.literal(true) });
const clipboard = z.object({ text: z.string(), supported: z.boolean() });
const deviceLog = z.object({
  log: z.string().nullable(),
  lineCount: z.int(),
  packageFound: z.boolean().nullable(),
  reason: z.string().nullable(),
});
const packageList: z.ZodType<DevicePackageList> = z.union([
  z.object({ packages: z.array(z.string()) }),
  z.object({
    packages: z.null(),
    exitCode: z.int(),
    reason: z.string().nullable(),
  }),
]);
const packageChange: z.ZodType<DevicePackageChange> = z.object({
  installed: z.boolean(),
  done: z.boolean(),
  reason: z.string().nullable(),
});
const shellResult = z.object({
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.int(),
});
const pulledFile = z.object({
  path: z.string(),
  contentBase64: z.string(),
  sizeBytes: z.int(),
});
const activityStart = z.object({
  started: z.boolean(),
  reason: z.string().nullable(),
});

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

  /** Installs an APK that the owner of the device may use. */
  async installApk(
    app: ExternalAutomationApplication,
    filePath: string,
    { signal, ...limits }: AndroidOperationLimits,
  ) {
    const { installed, reason } = await this.broker
      .installApk(app.id, attachmentOf(app), filePath, budgetOf(limits), signal)
      .catch(mayHaveRun)
      .catch((error: unknown) => {
        throw targetFailureOf(error)?.outcome === 'uncertain'
          ? apkInstallUnanswered(error)
          : error;
      });
    if (!installed) throw apkRefused(reason);
  }

  adapters(): Omit<AndroidConnectedAdapters, 'apks'> {
    const send = <T>(
      app: AndroidAutomationApplication,
      input: ExternalAutomationOperation,
      schema: z.ZodType<T>,
      signal?: AbortSignal,
    ) => {
      const answer = this.broker.automate(
        app.id,
        attachmentOf(app),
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
      readLog: (app, request, signal) =>
        send(app, { operation: 'readLog', ...request }, deviceLog, signal),
      startActivity: (app, request, signal) =>
        send(
          app,
          { operation: 'startActivity', request },
          activityStart,
          signal,
        ),
      listPackages: async (app, { includeSystem }, { signal, ...limits }) =>
        send(
          app,
          {
            operation: 'listPackages',
            includeSystem,
            timeoutMs: budgetOf(limits),
          },
          packageList,
          signal,
        ),
      changePackage: async (app, change, packageName, { signal, ...limits }) =>
        send(
          app,
          {
            operation: 'changePackage',
            change,
            packageName,
            timeoutMs: budgetOf(limits),
          },
          packageChange,
          signal,
        ),
      shell: async (app, command, timeoutMs, signal, deadline) =>
        send(
          app,
          {
            operation: 'shell',
            command,
            timeoutMs: budgetOf({ timeoutMs, deadline }),
          },
          shellResult,
          signal,
        ),
      pushFile: (app, path, contentBase64, signal) =>
        send(
          app,
          { operation: 'pushFile', path, contentBase64 },
          z.object({ pushed: z.literal(true) }),
          signal,
        ),
      pullFile: (app, path, signal) =>
        send(app, { operation: 'pullFile', path }, pulledFile, signal),
      deleteFile: (app, path, signal) =>
        send(
          app,
          { operation: 'deleteFile', path },
          z.object({ deleted: z.literal(true) }),
          signal,
        ),
      fileExists: async (app, path, signal) =>
        (
          await send(
            app,
            { operation: 'fileExists', path },
            z.object({ exists: z.boolean() }),
            signal,
          )
        ).exists,
      listFiles: async (app, path, signal) =>
        (
          await send(
            app,
            { operation: 'listFiles', path },
            z.object({ files: z.array(z.string()) }),
            signal,
          )
        ).files,
      screenshot: async (app, signal) => {
        const { pngBase64 } = await this.broker.screenshot(
          app.id,
          attachmentOf(app),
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
