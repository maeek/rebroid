import { access } from 'node:fs/promises';
import { androidRenderingSettingsSchema } from '@rebroid/core/contracts/settings-forms';

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * The GPU that the settings of a backup give to Android devices, when this
 * server does not have it. The server that made the backup may have numbered
 * its graphics cards differently, or have had one that this one lacks.
 */
export const missingRenderDeviceOf = async (
  settings: Readonly<Record<string, unknown>> | undefined,
  deviceExists: (path: string) => Promise<boolean> = exists,
): Promise<string | null> => {
  const rendering = androidRenderingSettingsSchema.safeParse(
    settings?.androidRendering,
  );
  if (!rendering.success || rendering.data.mode !== 'host') return null;
  const { renderDevice } = rendering.data;
  return renderDevice && !(await deviceExists(renderDevice))
    ? renderDevice
    : null;
};
