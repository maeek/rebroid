import { startDeviceActivity } from '@rebroid/core/android/device-activity';
import { readDeviceLog } from '@rebroid/core/android/device-log';
import {
  changeDevicePackage,
  listDevicePackages,
} from '@rebroid/core/android/device-packages';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import { readImageSize } from '../../common/image-data-url';
import type {
  AndroidAutomationAdapters,
  AndroidAutomationApplication,
  AndroidConnectedAdapters,
  AndroidControlPort,
  AndroidOperationLimits,
  ExternalAutomationApplication,
  ManagedAutomationApplication,
} from '../contracts/android-apps-automation.port';
import { launchManagedPackage } from './launch-managed-package';

/** Names the run of a device, for evidence that an AI step collects about it. */
export const deviceIdentity = (app: AndroidAutomationApplication) =>
  app.kind === 'external'
    ? ['external', app.id, app.attachmentId ?? 'offline'].join('|')
    : [
        app.id,
        app.containerId ?? 'no-container',
        app.containerName,
        app.networkName,
        app.adbPort,
        app.lastStartedAt?.getTime() ?? 'no-start',
      ].join('|');

const sharedAdapters = (
  app: AndroidAutomationApplication,
  {
    adb,
    display,
  }: {
    adb: Omit<
      AndroidConnectedAdapters['adb'],
      | 'launchPackage'
      | 'readLog'
      | 'startActivity'
      | 'listPackages'
      | 'changePackage'
    >;
    display: AndroidConnectedAdapters['display'];
  },
  apps: Pick<AndroidControlPort, 'launchPackage' | 'startActivity'>,
) =>
  ({
    screen: {
      capture: (signal) => adb.screenshot(app, signal),
      readUi: (signal) => adb.dumpUi(app, signal),
      identity: () => deviceIdentity(app),
    },
    pointer: {
      size: async (signal) => {
        const { dataUrl } = await adb.screenshot(app, signal);
        const size = await readImageSize(dataUrl);
        if (!size)
          throw new Error(
            'Could not determine Android display dimensions from the screenshot.',
          );
        return size;
      },
      tap: async (x, y, signal) => {
        await adb.tap(app, x, y, signal);
      },
      swipe: async (input, signal) => {
        await adb.swipe(app, input, signal);
      },
    },
    text: {
      type: async (text, signal) => {
        await adb.inputText(app, text, signal);
      },
    },
    clipboard: {
      read: (signal) => adb.getClipboard(app, signal),
      write: (text, signal) => adb.setClipboard(app, text, signal),
    },
    shell: {
      run: (command, { timeoutMs, signal, deadline }) =>
        adb.shell(app, command, timeoutMs, signal, deadline),
    },
    files: {
      push: async (path, contentBase64, signal) => {
        await adb.pushFile(app, path, contentBase64, signal);
      },
      pull: (path, signal) => adb.pullFile(app, path, signal),
      delete: async (path, signal) => {
        await adb.deleteFile(app, path, signal);
      },
      exists: (path, signal) => adb.fileExists(app, path, signal),
      list: (path, signal) => adb.listFiles(app, path, signal),
    },
    android: {
      key: async (key, signal) => {
        await adb.key(app, key, signal);
      },
      viewerControl: (command, signal) =>
        display.viewerControl(app, command, signal),
      ...apps,
    },
  }) satisfies TargetAdapters;

/** Ends a request to the broker at the time limit of the step. */
const withinLimits = ({
  timeoutMs,
  signal,
  deadline = Infinity,
}: AndroidOperationLimits) => {
  const timeout = AbortSignal.timeout(
    Math.max(0, Math.min(timeoutMs, deadline - Date.now())),
  );
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
};

/** What a workflow can use on a device that the owner connected. */
export const connectedDeviceAdapters = (
  app: ExternalAutomationApplication,
  adapters: AndroidConnectedAdapters,
): TargetAdapters => {
  const { adb, apks } = adapters;
  return {
    ...sharedAdapters(app, adapters, {
      launchPackage: async (packageName, limits) => {
        const result = await adb.launchPackage(
          app,
          packageName,
          withinLimits(limits),
        );
        const reason = result.installed
          ? 'Launcher activity failed.'
          : 'Package is not installed.';
        return { ...result, reason: result.launched ? null : reason };
      },
      startActivity: (request, limits) =>
        adb.startActivity(app, request, withinLimits(limits)),
    }),
    deviceLog: {
      read: (request, limits) =>
        adb.readLog(app, request, withinLimits(limits)),
    },
    androidApps: {
      list: (options, limits) => adb.listPackages(app, options, limits),
      install: (apkId, limits) => apks.install(app, apkId, limits),
      stop: (packageName, limits) =>
        adb.changePackage(app, 'stop', packageName, limits),
      clearData: (packageName, limits) =>
        adb.changePackage(app, 'clearData', packageName, limits),
      uninstall: (packageName, limits) =>
        adb.changePackage(app, 'uninstall', packageName, limits),
    },
  };
};

/** What a workflow can use on a device that Rebroid runs. */
export const managedDeviceAdapters = (
  app: ManagedAutomationApplication,
  adapters: AndroidAutomationAdapters,
): TargetAdapters => {
  const { adb, apks, networkPolicy } = adapters;
  const runWithin = (limits: AndroidOperationLimits) => (command: string) =>
    adb.shell(app, command, limits.timeoutMs, limits.signal, limits.deadline);
  // Conditions of later steps read the policy from the device.
  const notePolicy = ({
    networkPolicyEnabled,
    networkPolicyAllowCidrs,
    networkPolicyAllowInternet,
  }: ManagedAutomationApplication) => {
    Object.assign(app, {
      networkPolicyEnabled,
      networkPolicyAllowCidrs,
      networkPolicyAllowInternet,
    });
  };
  return {
    ...sharedAdapters(app, adapters, {
      launchPackage: (packageName, limits) =>
        launchManagedPackage(runWithin(limits), packageName),
      startActivity: (request, limits) =>
        startDeviceActivity(runWithin(limits), request),
    }),
    deviceLog: {
      read: (request, limits) => readDeviceLog(runWithin(limits), request),
    },
    androidApps: {
      list: (options, limits) => listDevicePackages(runWithin(limits), options),
      install: (apkId, limits) => apks.install(app, apkId, limits),
      stop: (packageName, limits) =>
        changeDevicePackage(runWithin(limits), 'stop', packageName),
      clearData: (packageName, limits) =>
        changeDevicePackage(runWithin(limits), 'clearData', packageName),
      uninstall: (packageName, limits) =>
        changeDevicePackage(runWithin(limits), 'uninstall', packageName),
    },
    network: {
      deviceId: app.id,
      updatePolicy: async (update) =>
        notePolicy(await networkPolicy.updateNetworkPolicy(app.id, update)),
      changeAllowedCidr: async (change) =>
        notePolicy(await networkPolicy.changeAllowedCidr(app.id, change)),
      noteEgressGateway: (gatewayId) => {
        app.egressGatewayId = gatewayId;
      },
    },
    androidUi: {
      dump: (signal) => adb.dumpUi(app, signal),
      findText: (input, signal) => adb.uiText(app, input, signal),
    },
    androidSystem: {
      rotateDisplay: async (orientation, signal) => {
        await adb.rotateDisplay(app, orientation, signal);
      },
    },
  };
};
