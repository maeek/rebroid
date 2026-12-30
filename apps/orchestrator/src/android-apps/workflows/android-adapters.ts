import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import { readImageSize } from '../../common/image-data-url';
import type {
  AndroidAutomationAdapters,
  AndroidAutomationApplication,
  AndroidConnectedAdapters,
  AndroidControlPort,
  ExternalAutomationApplication,
  ManagedAutomationApplication,
} from '../contracts/android-apps-automation.port';
import { changeManagedPackage } from './change-managed-package';
import { launchManagedPackage } from './launch-managed-package';
import { listManagedPackages } from './list-managed-packages';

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
    adb: Omit<AndroidConnectedAdapters['adb'], 'launchPackage'>;
    display: AndroidConnectedAdapters['display'];
  },
  launchPackage: AndroidControlPort['launchPackage'],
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
    android: {
      key: async (key, signal) => {
        await adb.key(app, key, signal);
      },
      viewerControl: (command, signal) =>
        display.viewerControl(app, command, signal),
      launchPackage,
    },
  }) satisfies TargetAdapters;

/** What a workflow can use on a device that the owner connected. */
export const connectedDeviceAdapters = (
  app: ExternalAutomationApplication,
  adapters: AndroidConnectedAdapters,
): TargetAdapters =>
  sharedAdapters(
    app,
    adapters,
    async (packageName, { timeoutMs, signal, deadline = Infinity }) => {
      const timeout = AbortSignal.timeout(
        Math.max(0, Math.min(timeoutMs, deadline - Date.now())),
      );
      const result = await adapters.adb.launchPackage(
        app,
        packageName,
        signal ? AbortSignal.any([signal, timeout]) : timeout,
      );
      const reason = result.installed
        ? 'Launcher activity failed.'
        : 'Package is not installed.';
      return { ...result, reason: result.launched ? null : reason };
    },
  );

/** What a workflow can use on a device that Rebroid runs. */
export const managedDeviceAdapters = (
  app: ManagedAutomationApplication,
  adapters: AndroidAutomationAdapters,
): TargetAdapters => {
  const { adb, apks, networkPolicy } = adapters;
  const shell: TargetAdapters['shell'] = {
    run: (command, { timeoutMs, signal, deadline }) =>
      adb.shell(app, command, timeoutMs, signal, deadline),
  };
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
    ...sharedAdapters(app, adapters, (packageName, limits) =>
      launchManagedPackage(shell, packageName, limits),
    ),
    shell,
    androidApps: {
      list: (options, limits) => listManagedPackages(shell, options, limits),
      install: (apkId, limits) => apks.install(app, apkId, limits),
      stop: (packageName, limits) =>
        changeManagedPackage(shell, 'stop', packageName, limits),
      clearData: (packageName, limits) =>
        changeManagedPackage(shell, 'clearData', packageName, limits),
      uninstall: (packageName, limits) =>
        changeManagedPackage(shell, 'uninstall', packageName, limits),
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
