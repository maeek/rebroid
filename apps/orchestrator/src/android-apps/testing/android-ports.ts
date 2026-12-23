import {
  connectedDeviceAdapters,
  managedDeviceAdapters,
} from '../workflows/android-adapters';

interface Fakes {
  adb?: object;
  display?: object;
  networkPolicy?: object;
}

/** The ports of a managed device as a workflow command gets them, over fakes of what they use. */
export const managedPorts = (app: object, fakes: Fakes = {}) =>
  managedDeviceAdapters(
    app as never,
    { adb: {}, display: {}, networkPolicy: {}, ...fakes } as never,
  );

/** The ports of a connected device, over fakes of the broker. */
export const connectedPorts = (app: object, fakes: Fakes = {}) =>
  connectedDeviceAdapters(
    { kind: 'external', ...app } as never,
    { adb: {}, display: {}, ...fakes } as never,
  );
